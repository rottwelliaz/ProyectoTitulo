// Test-only responses for the extended statistics contract. No production data.
export function statisticsFixture(base = { total: 0, estados: { pendiente: 0, confirmada: 0, finalizada: 0, cancelada: 0, rechazada: 0, inasistencia: 0 } }, from = '2030-01-01', to = '2030-01-31') {
  const count = base.estados.finalizada;
  const services = count ? [{ id: 'historical-cut', nombre: 'Corte histórico', atenciones: count, ingresosReferenciales: count * 12000, atencionesSinPrecio: 0, masSolicitado: true }] : [];
  return { ...base, desde: from, hasta: to, zonaHoraria: 'America/Santiago', agrupacion: from === to ? 'hora' : 'dia',
    resumen: { totalAtenciones: count, ingresosReferenciales: count * 12000, atencionesConPrecio: count, atencionesSinPrecio: 0, ingresoPromedio: count ? 12000 : 0, servicioMasSolicitado: services.length ? { ...services[0], empatado: false } : null },
    servicios: services, ingresos: [{ inicio: from, etiqueta: from, atenciones: count, ingresosReferenciales: count * 12000, atencionesSinPrecio: 0 }] };
}
