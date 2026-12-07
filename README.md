# LockerGo Frontend (Web + PWA iPhone)

Interfaz web y **Progressive Web App (PWA)** instalable en iPhone para el monitoreo y operación en tiempo real de **LockerGo**. Desarrollada con **Angular 22**, **TypeScript 6**, **SCSS** y **Chart.js / ng2-charts**, con actualizaciones instantáneas vía **Server-Sent Events (SSE)**.

## Ecosistema LockerGo

| Repositorio | Rol |
| :--- | :--- |
| **[lockergo-firmware](https://github.com/menchaca-andres/lockergo-firmware)** | Firmware ESP32 (MicroPython), 5 sensores, kiosco TFT y cola offline. |
| **[lockergo-backend](https://github.com/menchaca-andres/lockergo-backend)** | API REST (Express + TypeScript + Prisma + PostgreSQL) y streams SSE. |
| **[lockergo-frontend](https://github.com/menchaca-andres/lockergo-frontend)** | Dashboard web y PWA instalable para iPhone. |
| **[lockergo-app-movil](https://github.com/menchaca-andres/lockergo-app-movil)** | Aplicación móvil multi-rol (React Native + Expo). |

## Inicio rápido

Requisitos: **Bun 1.3+** y backend corriendo en `http://localhost:4000`.

```bash
bun install
bun run start
```

Disponible en `http://localhost:4200/`.

### Modo red local / instalación PWA en iPhone

Para acceder desde iPhone en la misma red Wi-Fi (con proxy `/api` → backend local):

```bash
bun run start:mobile
```

1. Abre `http://<IP-DE-TU-MAC>:4200` en Safari en tu iPhone.
2. Toca **Compartir → Agregar a pantalla de inicio**.
3. La app se instala en modo `standalone` con ícono propio (`apple-touch-icon.png`), zonas seguras `env(safe-area-inset-*)` y barra de navegación móvil inferior.

## Funcionalidades clave

| Módulo | Capacidades |
| :--- | :--- |
| **Dashboard de administración** | KPIs en vivo (lockers en línea, puertas abiertas, paquetes pendientes, aperturas del día, alertas y vibraciones), mapa de calor 30 días, ranking por casillero, distribución de paquetes y gráfico de alturas (`HC-SR04`, 0–20 cm). |
| **Monitoreo de 5 sensores** | Lecturas agrupadas por casillero con filtros (`Todos`, `Con alertas`, `Color`, `Vibración`, `Distancia`), swatches semánticos para `TCS3200` (`azul`, `amarillo`, `naranja`, `negro`) y badges de alerta para `SW-420`. |
| **Tiempo real (SSE)** | Suscripción automática con `EventSource`, reconexión exponencial y tickets efímeros (sin JWT en la URL). |
| **Seguridad en cliente** | Access token almacenado únicamente en memoria y refresh token en cookie `HttpOnly` (cero tokens en `localStorage`). |
| **Vistas por rol** | Experiencia dedicada para `ADMIN`, `DEPOSITANTE` y `CLIENTE`, además de panel de gestión de usuarios, casilleros, dispositivos y catálogo de sensores. |

## Scripts

| Comando | Descripción |
| :--- | :--- |
| `bun run start` | Servidor local Angular en `http://localhost:4200`. |
| `bun run start:mobile` | Servidor expuesto en `0.0.0.0` con `proxy.conf.json` para pruebas en iPhone/PWA. |
| `bun run build` | Compilación de producción en `dist/lockergo-frontend`. |
| `bun run test` | Pruebas unitarias con Karma/Jasmine. |
