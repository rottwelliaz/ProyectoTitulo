import '../styles/booking-progress.css';

export interface BookingStep {
  id: string;
  label: string;
  complete: boolean;
  available: boolean;
}

interface Props {
  steps: BookingStep[];
  current: number;
}

/** Presentation only: completion and navigation come from the real form state. */
export default function BookingProgress({ steps, current }: Props) {
  return <nav className="booking-progress" aria-label="Progreso de la reserva">
    <ol>
      {steps.map((step, index) => {
        const active = index === current;
        const content = <>
          <span className="booking-progress-number" aria-hidden="true">{index + 1}</span>
          <span className="booking-progress-label">{step.label}
            {step.complete && !active && <span className="booking-progress-check" aria-hidden="true"> ✓</span>}
          </span>
          <span className="sr-only">{active ? 'Paso actual' : step.complete ? 'Completado' : 'Pendiente'}</span>
        </>;
        return <li key={step.id} className={active ? 'is-current' : step.complete ? 'is-complete' : 'is-pending'} aria-current={active ? 'step' : undefined}>
          {step.available ? <a href={`#${step.id}`}>{content}</a> : <div>{content}</div>}
        </li>;
      })}
    </ol>
  </nav>;
}
