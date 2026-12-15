import { Button } from '@fluentui/react-components';
import { BranchFork16Regular } from '@fluentui/react-icons';
import type { Entity } from '../../data/schema.ts';
import { useI18n } from '../../i18n/index.ts';
import { cardController } from '../cardController.ts';
import { whyHref } from '../../modules/why/link.ts';

const TRACEABLE = new Set<Entity['kind']>(['issue', 'cause', 'solution', 'kpi', 'source']);

/** FR-407: opens the "why?" explorer on this item from its detail card or page. */
export function EntityWhyLink({ entity }: { entity: Entity }) {
  const { t } = useI18n();
  if (!TRACEABLE.has(entity.kind)) return null;
  return (
    <Button
      as="a"
      href={whyHref(entity.id)}
      size="small"
      appearance="secondary"
      icon={<BranchFork16Regular />}
      title={t('why.openTitle')}
      data-testid={`entity-why-${entity.id}`}
      onClick={() => cardController.closeNow()}
    >
      {t('why.open')}
    </Button>
  );
}
