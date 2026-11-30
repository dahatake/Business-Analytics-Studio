import { useMemo } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { compareArchitecture, LAYER_LABEL, type ArchBlock, type ArchComparisonStatus, type ArchLayerId } from './architecture.ts';
import { labelText } from './model.ts';
import type { ArchScene } from './models.ts';

type Pick = (id: string, anchor: Element) => void;

function ComparisonBlock({ block, status, selected, onPick }: {
  block: ArchBlock;
  status: ArchComparisonStatus;
  selected: boolean;
  onPick: Pick;
}) {
  const { t, lang } = useI18n();
  return (
    <button type="button" className={`td-compare-block is-${status}`} aria-pressed={selected}
      data-td-id={block.id} onClick={(event) => onPick(block.id, event.currentTarget)}>
      <span className="td-compare-name">{labelText(block.label, t, lang)}</span>
      <span className="td-compare-status">{t(`td.arch.compare.status.${status}`)}</span>
    </button>
  );
}

function LayerHeading({ id, rowSpan, selected, onPick }: {
  id: ArchLayerId;
  rowSpan: number;
  selected: boolean;
  onPick: Pick;
}) {
  const { t } = useI18n();
  return (
    <th scope="rowgroup" rowSpan={rowSpan}>
      <button type="button" className="td-compare-layer" aria-pressed={selected}
        data-td-id={`arch-layer-${id}`} onClick={(event) => onPick(`arch-layer-${id}`, event.currentTarget)}>
        {t(LAYER_LABEL[id])}
      </button>
    </th>
  );
}

/** Side-by-side layers preserve the available evidence without inventing replacement relationships. */
export function ArchComparison({ asis, tobe, selected, onPick }: {
  asis: ArchScene;
  tobe: ArchScene;
  selected: string | null;
  onPick: Pick;
}) {
  const { t, fmt } = useI18n();
  const comparison = useMemo(() => compareArchitecture(asis.arch, tobe.arch), [asis, tobe]);
  const statuses: ArchComparisonStatus[] = ['same', 'asisOnly', 'tobeOnly', 'unmatched'];
  return (
    <div className="td-comparison" data-testid="td-arch-comparison">
      <p className="td-compare-intro">{t('td.arch.compare.scope')}</p>
      <p className="td-compare-help">{t('td.arch.compare.formatHelp')}</p>
      <ul className="td-compare-provenance">
        <li>{t(asis.arch.source === 'pack' ? 'td.arch.compare.packAsis' : 'td.arch.compare.derivedAsis')}</li>
        <li>{t(tobe.arch.source === 'pack' ? 'td.arch.compare.packToBe' : 'td.arch.compare.derivedToBe')}</li>
      </ul>
      <ul className="td-compare-counts" aria-label={t('td.arch.compare.summary')}>
        {statuses.map((status) => (
          <li key={status} className={`td-compare-count is-${status}`} data-testid={`td-compare-count-${status}`}>
            {t(`td.arch.compare.count.${status}`, { n: fmt.integer(comparison.counts[status]) })}
          </li>
        ))}
      </ul>
      <table className="td-compare-table">
        <caption>{t('td.arch.compare.caption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('td.kind.layer')}</th>
            <th scope="col">{t('td.arch.asis')}</th>
            <th scope="col">{t('td.arch.tobe')}</th>
          </tr>
        </thead>
        {comparison.layers.map((layer) => {
          const matches = layer.rows.filter((row) => row.status === 'same');
          const unpaired = layer.rows.filter((row) => row.status !== 'same');
          const rowSpan = matches.length + (unpaired.length ? 2 : 0) || 1;
          const heading = <LayerHeading id={layer.id} rowSpan={rowSpan} selected={selected === `arch-layer-${layer.id}`} onPick={onPick} />;
          return (
            <tbody key={layer.id} data-testid={`td-compare-layer-${layer.id}`}>
              {matches.map((row, i) => (
                <tr key={row.asis.id} data-status={row.status}>
                  {i === 0 && heading}
                  {(['asis', 'tobe'] as const).map((side) => (
                    <td key={side}>
                      <ComparisonBlock block={row[side]} status={row.status} selected={selected === row[side].id} onPick={onPick} />
                    </td>
                  ))}
                </tr>
              ))}
              {unpaired.length > 0 && (
                <>
                  <tr>
                    {matches.length === 0 && heading}
                    <td colSpan={2} className="td-compare-unpaired-heading">{t('td.arch.compare.unpairedHeading')}</td>
                  </tr>
                  <tr data-status="unpaired">
                    {(['asis', 'tobe'] as const).map((side) => (
                      <td key={side}>
                        {unpaired.some((row) => row[side]) ? (
                          <ul className="td-compare-unpaired-list">
                            {unpaired.map((row) => {
                              const block = row[side];
                              return block && (
                                <li key={block.id}>
                                  <ComparisonBlock block={block} status={row.status} selected={selected === block.id} onPick={onPick} />
                                </li>
                              );
                            })}
                          </ul>
                        ) : <span className="td-compare-empty">{t('td.arch.compare.noUnpaired')}</span>}
                      </td>
                    ))}
                  </tr>
                </>
              )}
              {layer.rows.length === 0 && (
                <tr>
                  {heading}
                  <td><span className="td-compare-empty">{t('td.arch.compare.emptyLayer')}</span></td>
                  <td><span className="td-compare-empty">{t('td.arch.compare.emptyLayer')}</span></td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
