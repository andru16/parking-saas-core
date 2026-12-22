import { describe, it, expect } from 'vitest';
import { buildMembershipNewDocument } from '#services/printing/templates/membership.templates.js';

const configBundle = {
  print: {
    showLogo: false,
    showParkingName: true,
    showAddress: false,
    showPhone: false,
    showTaxId: false,
    header: '',
    footer: '',
    paperSize: '80mm',
    copies: 1,
    enableQr: false,
    enableBarcode: false,
    customMessages: { membership: '' },
    preferredAdapter: 'browser',
  },
  locale: { currency: 'COP', timezone: 'America/Bogota', locale: 'es-CO' },
  organization: { name: 'Parqueadero Test' },
};

describe('membership.templates — recibo multi-vehículo', () => {
  it('imprime un solo vehículo con placa y valor (legacy)', () => {
    const doc = buildMembershipNewDocument({
      membership: {
        _id: 'abc12345zzzz',
        name: 'Mensualidad',
        amount: 100000,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-01-31'),
        memberId: { name: 'Ana Pérez' },
        vehicleId: { plate: 'ABC123' },
      },
      configBundle,
    });

    const labels = doc.lines.map((l) => l.label);
    expect(labels).toContain('Placa');
    expect(labels).toContain('Valor');
    expect(doc.lines.find((l) => l.label === 'Placa').value).toBe('ABC123');
  });

  it('imprime cada vehículo con su monto y el total del grupo', () => {
    const doc = buildMembershipNewDocument({
      membership: {
        _id: 'groupmem1234',
        name: 'Mensualidad',
        amount: 180000,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-01-31'),
        memberId: { name: 'Luis Gómez' },
        vehicleId: { plate: 'AAA111' },
        groupVehicles: [
          { plate: 'AAA111', amount: 120000 },
          { plate: 'BBB222', amount: 60000 },
        ],
      },
      configBundle,
    });

    const vehicleLines = doc.lines.filter((l) => String(l.label).startsWith('Vehículo'));
    expect(vehicleLines).toHaveLength(2);
    expect(vehicleLines[0].value).toContain('AAA111');
    expect(vehicleLines[1].value).toContain('BBB222');
    const total = doc.lines.find((l) => l.label === 'Total');
    expect(total).toBeTruthy();
    expect(total.value).toMatch(/180/);
  });
});
