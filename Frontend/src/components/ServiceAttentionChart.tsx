import { PieChart, Pie, Sector, Tooltip, ResponsiveContainer, type PieLabelRenderProps, type PieSectorShapeProps } from 'recharts';
import type { StatisticsService } from '../lib/statisticsPeriod';

interface Props {
  services: StatisticsService[];
  total: number;
  leadingServiceId?: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
}
const colors = ['#FFC400', '#0D6EFD', '#0F766E', '#8B5CF6', '#F97316', '#38BDF8', '#DB2777', '#84CC16', '#A855F7', '#64748B'];
const attentionLabel = (count: number) => `${count} ${count === 1 ? 'atención' : 'atenciones'}`;
const percentage = (count: number, total: number) => count > 0 && count / total < .001 ? '<0,1 %'
  : new Intl.NumberFormat('es-CL', { style: 'percent', maximumFractionDigits: 1 }).format(total ? count / total : 0);

function serviceColor(index: number) {
  if (index < colors.length) return colors[index];
  // Extend the palette for any number of services without recycling adjacent colors.
  const hue = (index * 137.508 + 30) % 360, lightness = .46, amplitude = .68 * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
function labelColor(fill: string) {
  const rgb = [1, 3, 5].map(offset => parseInt(fill.slice(offset, offset + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const luminance = .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  return luminance <= 1.05 / 4.5 - .05 ? '#FFFFFF' : '#000000';
}
function percentLabel({ cx, cy, outerRadius, midAngle, startAngle, endAngle, percent, payload }: PieLabelRenderProps) {
  if (typeof cx !== 'number' || typeof cy !== 'number' || typeof outerRadius !== 'number' || typeof midAngle !== 'number' || !percent) return null;
  const radius = outerRadius * .65, span = Math.min(180, Math.abs(endAngle - startAngle));
  const text = percentage(payload.atenciones, payload.total);
  // Leave small sectors to the full legend rather than overlapping percentage labels.
  if (percent < .07 || outerRadius < 60 || 2 * radius * Math.sin(span * Math.PI / 360) < text.length * 7 + 12) return null;
  const angle = -midAngle * Math.PI / 180;
  return <text className="service-pie-percentage" x={cx + radius * Math.cos(angle)} y={cy + radius * Math.sin(angle)}
    textAnchor="middle" dominantBaseline="central" fill={labelColor(payload.fill)} pointerEvents="none">{text}</text>;
}

export default function ServiceAttentionChart({ services, total, leadingServiceId, selectedId, onSelect }: Props) {
  const entries = [...services].sort((a, b) => Number(b.id === leadingServiceId) - Number(a.id === leadingServiceId) || b.atenciones - a.atenciones)
    .map((item, index) => ({ ...item, total, fill: serviceColor(index) }));
  const renderSector = (props: PieSectorShapeProps) => <Sector {...props}
    className={`service-pie-sector${props.payload.id === selectedId ? ' is-selected' : ''}`}
    data-service-id={props.payload.id} data-inner-radius={props.innerRadius} data-outer-radius={props.outerRadius}
    data-start-angle={props.startAngle} data-end-angle={props.endAngle}
    role="button" tabIndex={0} aria-pressed={props.payload.id === selectedId}
    aria-label={`${props.payload.nombre}: ${attentionLabel(props.payload.atenciones)}, ${percentage(props.payload.atenciones, total)} del total`}
    onClick={() => onSelect(props.payload.id)}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(props.payload.id); } }} />;
  return <div className="service-pie-layout statistics-chart-viewport">
    <div className="service-pie-canvas" role="group" aria-label="Gráfico circular de atenciones por servicio">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart accessibilityLayer>
          <Pie data={entries} dataKey="atenciones" nameKey="nombre" cx="50%" cy="50%"
            innerRadius={0} outerRadius="88%" paddingAngle={0} minAngle={0}
            stroke="var(--pro-panel)" strokeWidth={2} labelLine={false} label={percentLabel} shape={renderSector}
            isAnimationActive={false} />
          <Tooltip content={({ active, payload }) => {
            const item = payload?.[0]?.payload;
            return active && item ? <div className="service-pie-tooltip"><strong>{item.nombre}</strong>
              <span>{item.atenciones} {item.atenciones === 1 ? 'atención realizada' : 'atenciones realizadas'}</span>
              <span>{percentage(item.atenciones, total)} del total</span></div> : null;
          }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
    <div className="service-pie-legend-scroll" tabIndex={0} role="region" aria-label="Leyenda de atenciones por servicio">
      <ul className="service-pie-legend">
        {entries.map(item => <li key={item.id}><button type="button" aria-pressed={selectedId === item.id} onClick={() => onSelect(item.id)}
          aria-label={`${item.nombre}: ${attentionLabel(item.atenciones)}, ${percentage(item.atenciones, total)} del total`}>
          <i style={{ backgroundColor: item.fill }} aria-hidden="true" /><span className="service-pie-name">{item.nombre}</span>
          <span className="service-pie-values">{attentionLabel(item.atenciones)} · {percentage(item.atenciones, total)}</span>
        </button></li>)}
      </ul>
    </div>
  </div>;
}
