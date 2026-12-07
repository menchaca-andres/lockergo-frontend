import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { BaseChartDirective, provideCharts, withDefaultRegisterables } from 'ng2-charts';
import type { ChartConfiguration, ChartData } from 'chart.js';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription, forkJoin } from 'rxjs';
import { DashboardApiService, AdminDashboardOverview } from '../../core/dashboard/dashboard-api.service';
import { DashboardLiveService, LiveStatus } from '../../core/dashboard/dashboard-live.service';
import { LockerOverview, LockersService } from '../../core/lockers/lockers.service';
import { LockerDetailService, LockerDetailState } from '../../core/lockers/locker-detail.service';
import {
  colorReadingDisplay,
  formatEventLabel,
  formatSensorValue
} from '../../core/lockers/sensor-display';

const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

type LockerComponentSnapshot = LockerDetailState['devices'][number]['components'][number];

interface LockerSensorSummary {
  lockerId: number;
  lockerName: string;
  components: LockerComponentSnapshot[];
}

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [BaseChartDirective, DatePipe, RouterLink],
  providers: [provideCharts(withDefaultRegisterables())],
  templateUrl: './admin-dashboard.component.html',
  styleUrl: './admin-dashboard.component.scss'
})
export class AdminDashboardComponent implements OnInit, OnDestroy {
  readonly overview = signal<AdminDashboardOverview | null>(null);
  readonly lockers = signal<LockerOverview[]>([]);
  readonly sensorSummaries = signal<LockerSensorSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly sensorLoading = signal(true);
  readonly sensorError = signal('');
  readonly sensorFilter = signal<'ALL' | 'ALERT' | 'COLOR' | 'VIBRATION' | 'DISTANCE'>('ALL');
  readonly liveStatus = signal<LiveStatus>('CONNECTING');
  readonly days = DAY_LABELS;
  readonly hours = Array.from({ length: 24 }, (_value, hour) => hour);
  readonly hasAlerts = computed(() => (this.overview()?.alerts.length ?? 0) > 0);
  readonly vibrationAlertCount = computed(() =>
    this.sensorSummaries().reduce(
      (total, summary) => total + summary.components.filter((component) => this.isVibrationAlert(component)).length,
      0
    ) + (this.overview()?.recentEvents.filter((event) => event.type === 'VIBRATION_DETECTED').length ?? 0)
  );
  readonly filteredSensorSummaries = computed(() => {
    const filter = this.sensorFilter();
    return this.sensorSummaries()
      .map((summary) => ({
        ...summary,
        components: summary.components.filter((component) => {
          const key = component.key.toLowerCase();
          const typeName = component.model.type.name.toLowerCase();
          if (filter === 'ALL') return true;
          if (filter === 'ALERT') {
            return this.isVibrationAlert(component) || (component.latestReading?.quality && component.latestReading.quality !== 'OK');
          }
          if (filter === 'COLOR') return key.includes('color') || typeName.includes('color') || !!this.colorSwatch(component);
          if (filter === 'VIBRATION') return key.includes('vibrat') || key.includes('sw') || typeName.includes('vibrac');
          return key.includes('dist') || typeName.includes('dist');
        })
      }))
      .filter((summary) => summary.components.length > 0);
  });
  readonly totalActivityCount = computed(
    () => (this.overview()?.activityHeatmap ?? []).reduce((total, cell) => total + cell.count, 0)
  );
  readonly rankingData = computed<ChartData<'bar'>>(() => {
    const ranking = this.overview()?.lockerRanking ?? [];
    return {
      labels: ranking.map((item) => item.lockerCode),
      datasets: [{
        data: ranking.map((item) => item.count),
        label: 'Aperturas',
        backgroundColor: '#148b7e',
        borderRadius: 6,
        barThickness: 16
      }]
    };
  });
  readonly packageData = computed<ChartData<'doughnut'>>(() => {
    const statuses = this.overview()?.packagesByStatus ?? [];
    return {
      labels: statuses.map(({ status }) => status === 'PENDING' ? 'Pendientes' : 'Recogidos'),
      datasets: [{
        data: statuses.map(({ count }) => count),
        backgroundColor: ['#e7a43b', '#178b74'],
        borderWidth: 0,
        hoverOffset: 5
      }]
    };
  });
  readonly packageMeasurementData = computed<ChartData<'bar'>>(() => {
    const measurements = this.overview()?.packageMeasurements ?? [];
    return {
      labels: measurements.map(({ packageCode, lockerCode }) => `${packageCode} · ${lockerCode}`),
      datasets: [{
        data: measurements.map(({ estimatedHeightCm }) => estimatedHeightCm),
        label: 'Altura estimada',
        backgroundColor: '#168b7e',
        borderRadius: 6,
        barThickness: 18
      }]
    };
  });
  readonly packageMeasurementChartHeight = computed(
    () => `${Math.max(180, (this.overview()?.packageMeasurements.length ?? 0) * 34)}px`
  );
  readonly rankingOptions: ChartConfiguration<'bar'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: 'y',
    plugins: { legend: { display: false } },
    scales: {
      x: { beginAtZero: true, grid: { color: 'rgba(120, 145, 146, .16)' }, ticks: { precision: 0 } },
      y: { grid: { display: false } }
    }
  };
  readonly packageOptions: ChartConfiguration<'doughnut'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '70%',
    plugins: { legend: { position: 'bottom' } }
  };
  readonly packageMeasurementOptions: ChartConfiguration<'bar'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: 'y',
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (context) => {
            const height = context.parsed.x;
            return typeof height === 'number' ? ` ${height.toFixed(1)} cm` : 'Sin medida válida';
          },
        afterLabel: (context) => {
          const measurement = this.overview()?.packageMeasurements[context.dataIndex];
          return measurement ? `Registrada: ${new Date(measurement.recordedAt).toLocaleString()}` : '';
        }
      }
      }
    },
    scales: {
      x: {
        beginAtZero: true,
        max: 20,
        title: { display: true, text: 'Altura estimada del paquete (cm)' },
        ticks: { precision: 1 },
        grid: { color: 'rgba(120, 145, 146, .16)' }
      },
      y: { grid: { display: false } }
    }
  };

  private readonly api = inject(DashboardApiService);
  private readonly live = inject(DashboardLiveService);
  private readonly lockersApi = inject(LockersService);
  private readonly lockerDetailApi = inject(LockerDetailService);
  private readonly streamDisposers = new Map<number, () => void>();
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private pollTimer?: ReturnType<typeof setInterval>;
  private sensorRequest?: Subscription;
  private destroyed = false;

  ngOnInit(): void {
    this.loadDashboard(true);
    this.pollTimer = setInterval(() => this.loadDashboard(false), 60_000);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    for (const dispose of this.streamDisposers.values()) dispose();
    this.streamDisposers.clear();
    this.sensorRequest?.unsubscribe();
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
  }

  setSensorFilter(filter: 'ALL' | 'ALERT' | 'COLOR' | 'VIBRATION' | 'DISTANCE'): void {
    this.sensorFilter.set(filter);
  }

  retry(): void {
    this.loadDashboard(true);
  }

  heatCount(dayOfWeek: number, hour: number): number {
    return this.overview()?.activityHeatmap.find(
      (cell) => cell.dayOfWeek === dayOfWeek && cell.hour === hour
    )?.count ?? 0;
  }

  heatBackground(dayOfWeek: number, hour: number): string {
    const cells = this.overview()?.activityHeatmap ?? [];
    const max = Math.max(1, ...cells.map((cell) => cell.count));
    const intensity = this.heatCount(dayOfWeek, hour) / max;
    return `rgba(25, 140, 126, ${0.08 + intensity * 0.92})`;
  }

  heatTextColor(dayOfWeek: number, hour: number): string {
    const cells = this.overview()?.activityHeatmap ?? [];
    const max = Math.max(1, ...cells.map((cell) => cell.count));
    return this.heatCount(dayOfWeek, hour) / max >= 0.5 ? '#fff' : '#18584f';
  }

  heatCellLabel(dayOfWeek: number, hour: number): string {
    const formatHour = (value: number) => String(value).padStart(2, '0');
    const nextHour = (hour + 1) % 24;
    const timezone = this.overview()?.activityRange.timezone ?? 'hora local';
    return `${DAY_LABELS[dayOfWeek]}, ${formatHour(hour)}:00–${formatHour(nextHour)}:00 ${timezone}: ${this.heatCount(dayOfWeek, hour)} aperturas`;
  }

  hasSensorComponents(): boolean {
    return this.sensorSummaries().some((summary) => summary.components.length > 0);
  }

  eventLabel(type: string): string {
    return formatEventLabel(type);
  }

  alertLabel(type: string): string {
    if (type === 'DEVICE_OFFLINE') return 'Dispositivo desconectado';
    if (type === 'DOOR_OPEN_TOO_LONG') return 'Puerta abierta demasiado tiempo';
    return this.eventLabel(type);
  }

  private loadDashboard(showLoading: boolean): void {
    if (this.lockers().length > 0) this.loadSensorSummaries(this.lockers());
    if (showLoading) {
      this.loading.set(true);
      this.error.set('');
    }
    this.api.adminOverview().subscribe({
      next: (overview) => {
        if (this.destroyed) return;
        this.overview.set(overview);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        if (this.destroyed) return;
        if (showLoading || !this.overview()) {
          this.error.set(this.errorMessage(error));
          this.loading.set(false);
        }
      }
    });
    if (this.streamDisposers.size === 0) {
      this.lockersApi.list().subscribe({
        next: (lockers) => {
          if (this.destroyed) return;
          this.lockers.set(lockers);
          this.loadSensorSummaries(lockers);
          for (const locker of lockers) {
            if (!locker.isActive || this.streamDisposers.has(locker.id_locker)) continue;
            const dispose = this.live.watchLocker(
              locker.id_locker,
              () => this.scheduleRefresh(),
              (status) => this.liveStatus.set(status)
            );
            this.streamDisposers.set(locker.id_locker, dispose);
          }
        },
        error: (error: unknown) => {
          if (!this.overview()) this.error.set(this.errorMessage(error));
        }
      });
    }
  }

  private loadSensorSummaries(lockers: LockerOverview[]): void {
    this.sensorRequest?.unsubscribe();
    this.sensorError.set('');
    if (lockers.length === 0) {
      this.sensorSummaries.set([]);
      this.sensorLoading.set(false);
      return;
    }

    this.sensorLoading.set(true);
    this.sensorRequest = forkJoin(
      lockers.map((locker) => this.lockerDetailApi.state(locker.id_locker))
    ).subscribe({
      next: (states) => {
        if (this.destroyed) return;
        this.sensorSummaries.set(states.map((state) => ({
          lockerId: state.locker.id_locker,
          lockerName: state.locker.name,
          components: state.devices.flatMap((device) =>
            device.components.filter((component) => component.isEnabled)
          )
        })));
        this.sensorLoading.set(false);
      },
      error: (error: unknown) => {
        if (this.destroyed) return;
        this.sensorError.set(this.sensorErrorMessage(error));
        this.sensorLoading.set(false);
      }
    });
  }

  componentValue(component: LockerComponentSnapshot): string {
    return formatSensorValue(component.latestReading, {
      unit: component.model.type.unit,
      key: component.key
    });
  }

  colorSwatch(component: LockerComponentSnapshot): string | null {
    return colorReadingDisplay(component.latestReading?.valueText)?.hex ?? null;
  }

  isVibrationAlert(component: LockerComponentSnapshot): boolean {
    const key = component.key.toLowerCase();
    return component.latestReading?.valueBool === true && (key.includes('vibrat') || key.includes('sw'));
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.loadDashboard(false), 300);
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) return 'No se pudo conectar con LockerGo.';
      if (typeof error.error?.message === 'string') return error.error.message;
    }
    return 'No se pudo cargar el dashboard. Inténtalo de nuevo.';
  }

  private sensorErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) return 'No se pudieron cargar las lecturas de los componentes.';
      if (typeof error.error?.message === 'string') return error.error.message;
    }
    return 'No se pudieron cargar las lecturas de los componentes.';
  }
}
