export interface ColorReadingDisplay {
  label: string;
  hex: string;
}

const COLOR_MAP: Record<string, ColorReadingDisplay> = {
  azul: { label: 'Azul · Documentos', hex: '#2563eb' },
  amarillo: { label: 'Amarillo · Ropa', hex: '#eab308' },
  naranja: { label: 'Naranja · Otros', hex: '#f97316' },
  negro: { label: 'Negro · Sin paquete', hex: '#1e293b' }
};

const EVENT_LABELS: Record<string, string> = {
  DOOR_OPENED: 'Puerta abierta',
  DOOR_CLOSED: 'Puerta cerrada',
  PACKAGE_DEPOSITED: 'Paquete depositado',
  PACKAGE_PICKED_UP: 'Paquete recogido',
  PACKET_DETECTED: 'Paquete detectado',
  PACKET_REMOVED: 'Paquete retirado',
  VIBRATION_DETECTED: 'Vibración detectada',
  SENSOR_ERROR: 'Error de sensor',
  SENSOR_OUT_OF_RANGE: 'Lectura fuera de rango',
  SENSOR_RECOVERED: 'Sensor recuperado'
};

export interface ReadingValueLike {
  valueNum: number | null;
  valueBool: boolean | null;
  valueText: string | null;
  payload: unknown;
}

export function colorReadingDisplay(valueText: string | null | undefined): ColorReadingDisplay | null {
  if (!valueText) return null;
  return COLOR_MAP[valueText.trim().toLowerCase()] ?? null;
}

export function formatSensorValue(
  reading: ReadingValueLike | null | undefined,
  options?: { unit?: string | null; key?: string | null }
): string {
  if (!reading) return 'Sin datos';
  if (reading.valueNum !== null) {
    return `${reading.valueNum}${options?.unit ? ` ${options.unit}` : ''}`;
  }
  if (reading.valueBool !== null) {
    const key = (options?.key ?? '').toLowerCase();
    if (key.includes('door') || key.includes('puerta')) {
      return reading.valueBool ? 'Cerrada' : 'Abierta';
    }
    if (key.includes('vibrat') || key.includes('sw420') || key.includes('sw-420')) {
      return reading.valueBool ? 'Vibración detectada' : 'Sin vibración';
    }
    return reading.valueBool ? 'Detectado' : 'No detectado';
  }
  if (reading.valueText !== null) {
    return colorReadingDisplay(reading.valueText)?.label ?? reading.valueText;
  }
  if (reading.payload !== null) return JSON.stringify(reading.payload);
  return 'Sin valor';
}

export function formatEventLabel(type: string): string {
  return EVENT_LABELS[type] ?? type.replaceAll('_', ' ').toLowerCase();
}
