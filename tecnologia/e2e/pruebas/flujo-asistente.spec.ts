import { expect, test, type Browser } from '@playwright/test';
import { ANA, CONSEJO, CONSEJO_B, OPERADOR } from '../datos.js';
import { ingresar, persona as entrar, tokenDe } from '../ayudas.js';
// Generador de PDF de las pruebas del servidor, ya compilado (`npm run construir`).
import { pdfDePrueba } from '../../siJASS-clean-architecture/dist/pruebas/pdf-prueba.js';

async function persona(browser: Browser, cuenta: typeof OPERADOR) {
  const { contexto, page } = await entrar(browser, cuenta);
  await page.getByRole('navigation', { name: 'Secciones del personal' }).getByRole('link', { name: 'Asistente' }).click();
  await expect(page.getByRole('heading', { name: 'Asistente documental' })).toBeVisible();
  return { contexto, page };
}

test('el operador conversa con el asistente: saludo, citas con documento y página, lo que no sabe y la dosis, con el aviso de corpus de ejemplo', async ({ browser }) => {
  const { contexto, page } = await persona(browser, OPERADOR);
  await expect(page.getByTestId('aviso-corpus-ejemplo')).toContainText('Documentos de EJEMPLO');
  await expect(page.getByTestId('saludo-inicial')).toContainText('Hola, Julia');

  const decir = async (texto: string, tipo: string) => {
    await page.getByLabel('Tu mensaje').fill(texto);
    await page.getByRole('button', { name: 'Enviar' }).click();
    const respuesta = page.getByTestId('turno-asistente').last();
    await expect(page.getByTestId('turno-persona').last()).toContainText(texto);
    await expect(respuesta).toHaveAttribute('data-tipo', tipo);
    return respuesta;
  };

  await expect(await decir('Hola', 'saludo')).toContainText('Qué gusto saludarte');
  const conCitas = await decir('¿Cómo se hace la lectura con el comparador DPD?', 'respuesta');
  const primera = conCitas.getByTestId('citas').getByRole('listitem').first();
  await expect(primera).toContainText('EJEMPLO — Guía de lectura de cloro residual con comparador DPD');
  await expect(primera).toContainText('versión 0.1-ejemplo · página 2');
  await expect(primera).toContainText('comparador DPD');

  const noSabe = await decir('¿Cuál es la capital de Francia?', 'sin-informacion');
  await expect(noSabe).toContainText('no la encuentro');
  await expect(noSabe.getByTestId('citas')).toHaveCount(0);

  const dosis = await decir('¿Cuánto hipoclorito debo agregar al reservorio?', 'fuera-de-alcance');
  await expect(dosis).toContainText('responsable técnico');
  await expect(dosis.getByTestId('citas')).toHaveCount(0);
  expect(await dosis.textContent()).not.toMatch(/\d+\s?(g|gramos|ml|litros)\b/i);

  await page.getByRole('button', { name: 'Nueva conversación' }).click();
  await expect(page.getByTestId('turno-persona')).toHaveCount(0);

  await contexto.close();
});

test('el asociado no ve el asistente y el servidor le niega la consulta', async ({ browser }) => {
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await ingresar(page, ANA);
  await page.waitForURL(/\/portal$/);
  await expect(page.getByRole('link', { name: 'Asistente' })).toHaveCount(0);
  const token = await tokenDe(page);
  const estado = await page.evaluate(async (t) => {
    const r = await fetch('/v1/asistente/consultas', { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ pregunta: '¿cómo se toma la muestra?' }) });
    return r.status;
  }, token);
  expect(estado).toBe(403);
  await contexto.close();
});

test('el consejo sube un PDF, el asistente responde solo con él, el operador no puede gestionarlo y al eliminarlo vuelve el ejemplo', async ({ browser }) => {
  const consejo = await persona(browser, CONSEJO);
  const panel = consejo.page.getByRole('region', { name: 'Documentos de tu JASS' });
  const pdf = pdfDePrueba(['La asamblea general ordinaria se reúne el primer domingo de cada trimestre en el local comunal.', 'El socio con DNI 70123456 firmó el acta.']);
  await panel.getByLabel(/Archivo/).setInputFiles({ name: 'estatuto_interno.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(panel.getByLabel('Título')).toHaveValue('estatuto interno');
  await panel.getByRole('button', { name: 'Subir documento' }).click();
  await expect(panel.getByTestId('error-documento')).toContainText('Marca la confirmación');
  await panel.getByRole('checkbox').check();
  await panel.getByRole('button', { name: 'Subir documento' }).click();
  await expect(panel.getByTestId('aviso-documento')).toContainText('se cargó con 2 páginas. No se usan 1 página');
  await expect(consejo.page.getByTestId('aviso-documentos-cargados')).toBeVisible();
  await expect(consejo.page.getByTestId('aviso-corpus-ejemplo')).toHaveCount(0);

  const operador = await persona(browser, OPERADOR);
  await expect(operador.page.getByTestId('documentos')).toContainText('estatuto interno');
  await expect(operador.page.getByRole('region', { name: 'Documentos de tu JASS' })).toHaveCount(0);
  await operador.page.getByLabel('Tu mensaje').fill('¿Cuándo se reúne la asamblea general ordinaria?');
  await operador.page.getByRole('button', { name: 'Enviar' }).click();
  await expect(operador.page.getByTestId('turno-asistente')).toHaveAttribute('data-tipo', 'respuesta');
  const cita = operador.page.getByTestId('citas').getByRole('listitem').first();
  await expect(cita).toContainText('primer domingo de cada trimestre');
  await expect(cita).toContainText('estatuto interno');
  await expect(cita).toContainText('página 1');
  expect(await operador.page.textContent('body')).not.toContain('70123456');

  const otra = await persona(browser, CONSEJO_B);
  await expect(otra.page.getByTestId('aviso-corpus-ejemplo')).toBeVisible();
  await expect(otra.page.getByTestId('documentos')).not.toContainText('estatuto interno');

  await panel.getByRole('button', { name: 'Eliminar estatuto interno' }).click();
  await panel.getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(consejo.page.getByTestId('aviso-corpus-ejemplo')).toBeVisible();

  for (const p of [consejo, operador, otra]) await p.contexto.close();
});
