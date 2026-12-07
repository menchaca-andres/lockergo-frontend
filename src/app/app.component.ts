import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';

const DISMISS_KEY = 'lockergo_ios_install_dismissed';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly title = 'LockerGo';
  readonly user = this.auth.user;
  readonly isAdmin = computed(() => this.auth.user()?.role === 'ADMIN');
  readonly showIosInstallBanner = signal(false);
  readonly isStandalone = signal(false);

  ngOnInit(): void {
    this.registerServiceWorker();
    this.detectIosInstallPrompt();
  }

  dismissInstallBanner(): void {
    this.showIosInstallBanner.set(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors in private browsing mode.
    }
  }

  logout(): void {
    this.auth.logout().subscribe({
      complete: () => {
        void this.router.navigate(['/login']);
      },
      error: () => {
        this.auth.clearSession();
        void this.router.navigate(['/login']);
      }
    });
  }

  private registerServiceWorker(): void {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) {
      return;
    }
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker is progressive enhancement; app works normally without it.
    });
  }

  private detectIosInstallPrompt(): void {
    if (typeof window === 'undefined') return;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
    this.isStandalone.set(standalone);
    if (standalone) return;

    const ua = nav.userAgent || '';
    const isIos =
      /iPhone|iPad|iPod/i.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    if (!isIos) return;

    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      dismissed = false;
    }
    if (!dismissed) {
      this.showIosInstallBanner.set(true);
    }
  }
}
