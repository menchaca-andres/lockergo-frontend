import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, forkJoin, map, of, Subscription } from 'rxjs';
import { DashboardApiService, LockerPackage, PackageLockerOption, PackageLiveUpdate } from '../../core/dashboard/dashboard-api.service';
import { DashboardLiveService, LiveStatus } from '../../core/dashboard/dashboard-live.service';
import { AuthService } from '../../core/auth/auth.service';
import { LockerDetailService, LockerDetailState } from '../../core/lockers/locker-detail.service';
import { DeviceStatus } from '../../core/lockers/lockers.service';

type DepositorLockerSummary = {
  locker: LockerDetailState['locker'];
  deviceStatus: DeviceStatus;
  doorOpen: boolean | null;
  components: LockerDetailState['devices'][number]['components'];
};

@Component({
  selector: 'app-depositor-dashboard',
  standalone: true,
  imports: [DatePipe, FormsModule],
  templateUrl: './depositor-dashboard.component.html',
  styleUrl: './depositor-dashboard.component.scss'
})
export class DepositorDashboardComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  readonly packages = signal<LockerPackage[]>([]);
  readonly lockers = signal<PackageLockerOption[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly formError = signal('');
  readonly notice = signal('');
  readonly liveStatus = signal<LiveStatus>('CONNECTING');
  readonly lockerStates = signal<DepositorLockerSummary[]>([]);
  readonly lockerStateLoading = signal(false);
  readonly lockerStateError = signal('');
  readonly lockerStreamStatuses = signal<Record<number, LiveStatus>>({});
  draft = { code: '', lockerId: '', clientEmail: '' };

  private readonly api = inject(DashboardApiService);
  private readonly live = inject(DashboardLiveService);
  private readonly lockerDetailApi = inject(LockerDetailService);
  private readonly lockerStreamDisposers = new Map<number, () => void>();
  private streamDispose?: () => void;
  private lockerStateRequest?: Subscription;
  private pollTimer?: ReturnType<typeof setInterval>;
  private lockerRefreshTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  get pendingCount(): number {
    return this.packages().filter((item) => item.status === 'PENDING').length;
  }

  get pickedUpCount(): number {
    return this.packages().filter((item) => item.status === 'PICKED_UP').length;
  }

  ngOnInit(): void {
    this.loadDashboard();
    this.streamDispose = this.live.watchPackages(
      (update) => this.applyPackageUpdate(update),
      (status) => this.liveStatus.set(status)
    );
    this.pollTimer = setInterval(() => this.loadDashboard(false), 60_000);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.streamDispose?.();
    for (const dispose of this.lockerStreamDisposers.values()) dispose();
    this.lockerStreamDisposers.clear();
    this.lockerStateRequest?.unsubscribe();
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.lockerRefreshTimer) clearTimeout(this.lockerRefreshTimer);
  }

  submit(): void {
    if (!this.draft.code.trim() || !this.draft.clientEmail.trim() || !this.draft.lockerId) {
      this.formError.set('Completa los tres campos para registrar el paquete.');
      return;
    }
    this.saving.set(true);
    this.formError.set('');
    this.notice.set('');
    this.api.createPackage({
      code: this.draft.code.trim(),
      lockerId: Number(this.draft.lockerId),
      clientEmail: this.draft.clientEmail.trim()
    }).subscribe({
      next: (packageRecord) => {
        this.packages.update((items) => [
          packageRecord,
          ...items.filter((item) => item.id_package !== packageRecord.id_package)
        ]);
        this.syncPendingLockerStreams(this.packages());
        this.draft = { code: '', lockerId: '', clientEmail: '' };
        this.notice.set('Paquete pre-registrado. Se actualizará al depositarse en el locker.');
        this.saving.set(false);
      },
      error: (error: unknown) => {
        this.formError.set(this.errorMessage(error, 'No se pudo registrar el paquete.'));
        this.saving.set(false);
      }
    });
  }

  retry(): void {
    this.error.set('');
    this.loading.set(true);
    this.loadDashboard();
  }

  private loadDashboard(showLoading = true): void {
    if (showLoading) this.loading.set(true);
    this.error.set('');
    this.api.packages().subscribe({
      next: (packages) => {
        if (this.destroyed) return;
        this.packages.set(packages);
        this.syncPendingLockerStreams(packages);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        if (this.destroyed) return;
        this.error.set(this.errorMessage(error, 'No se pudieron cargar tus paquetes.'));
        this.loading.set(false);
      }
    });
    if (this.lockers().length === 0) {
      this.api.packageLockerOptions().subscribe({
        next: (lockers) => this.lockers.set(lockers),
        error: (error: unknown) => this.formError.set(this.errorMessage(error, 'No se pudieron cargar los lockers disponibles.'))
      });
    }
  }

  private applyPackageUpdate(update: PackageLiveUpdate): void {
    const found = this.packages().some((item) => item.id_package === update.package.id_package);
    if (!found) {
      this.loadDashboard(false);
      return;
    }
    this.packages.update((items) =>
      items.map((item) => item.id_package === update.package.id_package
        ? { ...item, ...update.package }
        : item)
    );
    this.syncPendingLockerStreams(this.packages());
  }

  private pendingLockers(packages: LockerPackage[]): LockerPackage['locker'][] {
    const lockers = new Map<number, LockerPackage['locker']>();
    for (const item of packages) {
      if (item.status === 'PENDING') lockers.set(item.locker.id_locker, item.locker);
    }
    return [...lockers.values()];
  }

  private syncPendingLockerStreams(packages: LockerPackage[]): void {
    const lockers = this.pendingLockers(packages);
    const lockerIds = new Set(lockers.map((locker) => locker.id_locker));
    for (const [lockerId, dispose] of this.lockerStreamDisposers) {
      if (lockerIds.has(lockerId)) continue;
      dispose();
      this.lockerStreamDisposers.delete(lockerId);
      this.lockerStreamStatuses.update((statuses) => {
        const updated = { ...statuses };
        delete updated[lockerId];
        return updated;
      });
    }
    for (const locker of lockers) {
      if (this.lockerStreamDisposers.has(locker.id_locker)) continue;
      const dispose = this.live.watchLocker(
        locker.id_locker,
        () => this.scheduleLockerStateRefresh(),
        (status) => this.lockerStreamStatuses.update((statuses) => ({
          ...statuses,
          [locker.id_locker]: status
        }))
      );
      this.lockerStreamDisposers.set(locker.id_locker, dispose);
    }
    this.refreshLockerStates(lockers);
  }

  private scheduleLockerStateRefresh(): void {
    if (this.lockerRefreshTimer) clearTimeout(this.lockerRefreshTimer);
    this.lockerRefreshTimer = setTimeout(() => {
      this.refreshLockerStates(this.pendingLockers(this.packages()));
    }, 350);
  }

  private refreshLockerStates(lockers: LockerPackage['locker'][]): void {
    this.lockerStateRequest?.unsubscribe();
    this.lockerStateError.set('');
    if (lockers.length === 0) {
      this.lockerStates.set([]);
      this.lockerStateLoading.set(false);
      return;
    }

    this.lockerStateLoading.set(true);
    const requests = lockers.map((locker) =>
      this.lockerDetailApi.depositorState(locker.id_locker).pipe(
        map((state) => ({ locker, state, failed: false as const })),
        catchError((error: unknown) => of({ locker, error, failed: true as const }))
      )
    );
    this.lockerStateRequest = forkJoin(requests).subscribe({
      next: (results) => {
        if (this.destroyed) return;
        const failures = results.filter((result) => result.failed);
        this.lockerStateError.set(failures.length > 0
          ? `No se pudo actualizar el estado de: ${failures.map(({ locker }) => locker.name).join(', ')}. Se reintentará automáticamente.`
          : '');
        this.lockerStates.set(results.flatMap((result) =>
          result.failed ? [] : [this.toLockerSummary(result.state)]
        ));
        this.lockerStateLoading.set(false);
      },
      error: () => {
        if (this.destroyed) return;
        this.lockerStateError.set('No se pudo actualizar el estado de los lockers. Se reintentará automáticamente.');
        this.lockerStateLoading.set(false);
      }
    });
  }

  private toLockerSummary(state: LockerDetailState): DepositorLockerSummary {
    const components = state.devices.flatMap((device) =>
      device.components.filter((component) => component.isEnabled)
    );
    const doorReading = components.find((component) => component.key === 'door')?.latestReading;
    const deviceStatus: DeviceStatus = state.devices.length === 0
      ? 'NO_DEVICE'
      : state.devices.some((device) => device.connectionStatus === 'ONLINE')
        ? 'ONLINE'
        : state.devices.some((device) => device.connectionStatus === 'OFFLINE')
          ? 'OFFLINE'
          : 'INACTIVE';
    return {
      locker: state.locker,
      deviceStatus,
      doorOpen: doorReading?.valueBool == null ? null : !doorReading.valueBool,
      components: components.filter((component) => component.key !== 'door')
    };
  }

  connectionLabel(status: DeviceStatus): string {
    switch (status) {
      case 'ONLINE': return 'Dispositivo en línea';
      case 'OFFLINE': return 'Dispositivo desconectado';
      case 'INACTIVE': return 'Dispositivo inactivo';
      case 'NO_DEVICE': return 'Sin dispositivo';
    }
  }

  streamLabel(lockerId: number): string {
    switch (this.lockerStreamStatuses()[lockerId]) {
      case 'LIVE': return 'Actualización en vivo';
      case 'RECONNECTING': return 'Reconectando…';
      case 'UNAVAILABLE': return 'En vivo no disponible';
      case 'CONNECTING':
      default: return 'Conectando…';
    }
  }

  componentValue(component: LockerDetailState['devices'][number]['components'][number]): string {
    const reading = component.latestReading;
    if (!reading) return 'Sin lectura';
    if (reading.valueBool !== null) {
      if (component.key === 'obstacle' || component.key === 'vibration') {
        return reading.valueBool ? 'Detectado' : 'No detectado';
      }
      return reading.valueBool ? 'Activo' : 'Inactivo';
    }
    if (reading.valueNum !== null) {
      const value = reading.valueNum.toLocaleString('es-BO', { maximumFractionDigits: 2 });
      return component.model.type.unit ? `${value} ${component.model.type.unit}` : value;
    }
    return reading.valueText ?? 'Sin lectura';
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) return 'No se pudo conectar con LockerGo.';
      if (error.status === 409) return 'Ya existe un paquete con ese código.';
      if (typeof error.error?.message === 'string') return error.error.message;
    }
    return fallback;
  }
}
