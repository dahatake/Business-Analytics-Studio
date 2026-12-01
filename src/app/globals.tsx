import * as show from '../modules/show/global.tsx';
import * as project from '../modules/project/global.tsx';
import * as ai from '../modules/ai/global.tsx';
import * as ink from '../modules/ink/global.tsx';
import * as threed from '../modules/threed/global.tsx';
import * as usecases from '../modules/usecases/global.tsx';
import * as ops from '../modules/ops/global.tsx';

const MODULES = [project, show, ai, ink, threed, usecases, ops];
/** Modules whose top-bar controls are commands (second row). The project module provides the work context (first row). */
const ACTION_MODULES = [show, ai, ink, threed, usecases, ops];

/** First row: where the user is working (work-target menu and export). */
export function ContextSlot({ restricted = false }: { restricted?: boolean }) {
  return <project.TopBarSlot restricted={restricted} />;
}

export function StepperSlot() {
  return <project.Stepper />;
}

/** Full-width band under the live bar: the current step's to-do (exit criteria of its deliverable). */
export function StepBandSlot() {
  return <project.StepBand />;
}

/** Command row: module actions (presentation, AI, ink). */
export function ActionSlots() {
  return (
    <>
      {ACTION_MODULES.map((m, i) => <m.TopBarSlot key={i} />)}
    </>
  );
}

/** Module-provided overlays mounted once (e.g. presentation layer, confirmations). */
export function Overlays() {
  return (
    <>
      {MODULES.map((m, i) => <m.Overlay key={i} />)}
    </>
  );
}
