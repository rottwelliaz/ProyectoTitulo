from pathlib import Path
import json, hashlib, re, collections, pymupdf, zipfile

root = Path('Actualizacion_Estadisticas_CBC')
errors = []
for p in root.rglob('*.md'):
    t = p.read_text(encoding='utf8')
    if '\ufffd' in t or re.search('\u00c3[\u0080-\u00bf]', t):
        errors.append('encoding:' + str(p))
    for link in re.findall(r'\]\(([^)]+)\)', t):
        if not link.startswith(('https://', 'http://')) and not (p.parent / link.split('#')[0]).exists():
            errors.append('link:' + str(p))
for p in (root / 'Actualizacion_LaTeX').glob('*.tex'):
    t = '\n'.join(line for line in p.read_text(encoding='utf8').splitlines() if not line.lstrip().startswith('%'))
    t = re.sub(r'\\[{}%]', '', t)
    n = 0
    for c in t:
        n += 1 if c == '{' else -1 if c == '}' else 0
        if n < 0:
            errors.append('braceorder:' + str(p))
            break
    if n:
        errors.append('braces:' + str(p))
    if collections.Counter(re.findall(r'\\begin\{([^}]+)\}', t)) != collections.Counter(re.findall(r'\\end\{([^}]+)\}', t)):
        errors.append('env:' + str(p))
before = json.loads(Path('tmp/pdfs/software-before.json').read_text(encoding='utf8'))
modified = [p for p, h in before.items() if not Path(p).exists() or hashlib.sha256(Path(p).read_bytes()).hexdigest() != h]
protected = {key: hashlib.sha256(Path(key).read_bytes()).hexdigest() == h for key, h in before.items()}
(root / 'Evidencias/software-integridad-sha256.json').write_text(json.dumps({'sha256_antes': before, 'coincidencia_despues': protected}, indent=2), encoding='utf8')
backend = [json.loads(x) for x in (root / 'Evidencias/backend-estadisticas-resultados.ndjson').read_text(encoding='utf8').splitlines()]
frontendlog = (root / 'Evidencias/frontend-estadisticas-final.log').read_text(encoding='utf8')
assert len(backend) == 10 and all(x['status'] == 'aprobada' for x in backend)
assert '102 passed' in frontendlog
matched = {}
for stage, paths in [
    ('professional-statistics', ['backend/src/controllers/profesional.ts', 'backend/src/services/professionalStatistics.ts', 'backend/tests/professional-statistics-postgres.test.cjs']),
    ('statistics-pie', ['Frontend/src/components/ProfessionalStatistics.tsx', 'Frontend/src/components/ServiceAttentionChart.tsx', 'Frontend/src/styles/professional-statistics.css', 'Frontend/tests/professional-statistics.spec.ts'])
]:
    m = json.loads((Path('quality-artifacts') / stage / 'change-manifest.json').read_text(encoding='utf-8-sig'))
    for p in paths:
        matched[p] = hashlib.sha256(Path(p).read_bytes()).hexdigest() == m['sha256_archivos'][p]
png = pymupdf.Pixmap(str(root / 'Actualizacion_LaTeX/figuras/estadisticas-profesionales.png'))
assert (png.width, png.height) == (1366, 1672)
pdf = Path('2026_2_IECI_FINAL_PT_VALD___FloresCares (56).pdf')
report = {
    'fecha_revision': '2026-12-09',
    'zona_horaria': 'America/Santiago',
    'informe_referencia': pdf.name,
    'informe_sha256': hashlib.sha256(pdf.read_bytes()).hexdigest(),
    'documentos_markdown_principales': len(list(root.glob('*.md'))),
    'fragmentos_tex': len(list((root / 'Actualizacion_LaTeX').glob('*.tex'))),
    'errores_enlaces_codificacion_estructura_tex': errors,
    'archivos_software_protegidos': len(before),
    'archivos_software_modificados': modified,
    'coincidencia_hashes_con_ejecuciones_registradas': matched,
    'pruebas_backend_estadisticas_registradas': len(backend),
    'ejecuciones_frontend_estadisticas_registradas': 102,
    'nueva_ejecucion_pruebas_durante_tarea': False,
    'captura_principal_pixeles': [png.width, png.height],
    'captura_inspeccionada_visualmente': True,
    'captura_datos': 'controlados_por_fixture_Playwright',
    'compilacion_integral_latex': 'pendiente_en_Overleaf_sin_proyecto_fuente_completo',
}
assert not errors and not modified and all(matched.values())
assert report['documentos_markdown_principales'] == 11
(root / 'Evidencias/verificacion-documental.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
archive = root.with_suffix('.zip')
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
    for p in sorted(root.rglob('*')):
        if p.is_file():
            z.write(p, p.as_posix())
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
print(json.dumps(report, ensure_ascii=True, indent=2))
print('ZIP:', archive.resolve(), archive.stat().st_size)
