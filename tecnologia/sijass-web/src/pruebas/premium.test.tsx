import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Importe } from '../Importe';
import { formatearSoles } from '../lib/dinero';
import { columnasDe, cuando, mesDe, porcentajeCobrado, saludo, valorCloro } from '../v3/datos';
import { Gotas } from '../v3/base';

const cuota = (id: string, periodo: string, pagado: number) =>
  ({ id, periodo, importeCentimos: 1500, pagadoCentimos: pagado, pendienteCentimos: 1500 - pagado, estado: pagado >= 1500 ? 'pagada' as const : pagado ? 'parcial' as const : 'pendiente' as const });

describe('cifras de la caja (las suma la API)', () => {
  it('porcentaje cobrado, sin dividir por cero, y los meses como los pide la gráfica', () => {
    expect(porcentajeCobrado({ emitidoCentimos: 13500, cobradoCentimos: 6750 })).toBe(50);
    expect(porcentajeCobrado({ emitidoCentimos: 0, cobradoCentimos: 0 })).toBe(0);
    expect(columnasDe({ porMes: [{ periodo: '2026-09', emitidoCentimos: 4500, cobradoCentimos: 3000 }] }))
      .toEqual([{ periodo: '2026-09', emitido: 4500, cobrado: 3000 }]);
  });
});

describe('textos de fecha y valores', () => {
  const ahora = new Date('2026-11-26T22:30:00Z'); // 5:30 p. m. en Lima
  it('cuándo: hoy, ayer o la fecha, en hora de Lima', () => {
    expect(cuando('2026-11-26T19:01:00Z', false, ahora)).toBe('hoy, 2:01 p. m.');
    expect(cuando('2026-11-25T22:01:00Z', false, ahora)).toBe('ayer, 5:01 p. m.');
    expect(cuando('2026-11-23T13:05:00Z', true, ahora)).toBe('23 nov');
    expect(cuando('2026-11-27T03:00:00Z', true, ahora)).toBe('hoy');
  });
  it('saludo según la hora de Lima, mes y valor de cloro tal como se anotó', () => {
    expect(saludo(ahora)).toBe('Buenas tardes');
    expect(saludo(new Date('2026-11-26T14:00:00Z'))).toBe('Buenos días');
    expect(mesDe('2026-09')).toBe('Septiembre');
    expect(valorCloro(0.65)).toBe('0.65');
    expect(valorCloro(0.8)).toBe('0.8');
  });
});

it('cada mes es una gota con su estado escrito (llena, a medias o vacía)', () => {
  render(<Gotas cuotas={[cuota('c3', '2026-11', 0), cuota('c1', '2026-09', 1500), cuota('c2', '2026-10', 750)]} />);
  expect(screen.getAllByRole('img').map((g) => g.getAttribute('aria-label'))).toEqual(['Septiembre: pagado', 'Octubre: parcial', 'Noviembre: pendiente']);
  expect(screen.getByText('7.5')).toBeInTheDocument();
});

it('publica inmediatamente el importe final al actualizar un saldo', () => {
  const { rerender } = render(<Importe centimos={1250} />);
  expect(screen.getByText(formatearSoles(1250))).toBeVisible();
  rerender(<Importe centimos={0} />);
  expect(screen.getByText(formatearSoles(0))).toBeVisible();
});
