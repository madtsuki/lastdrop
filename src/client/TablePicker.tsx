import { Choice, ChoiceGroup } from './Choice.tsx';
import { tableIds, tuning } from './content.ts';
import { t, tId } from './i18n.ts';

export function TablePicker(props: { value: string; onChange(table: string): void }) {
  return (
    <ChoiceGroup label={t('setup.table')} className="sm:grid-cols-3">
      {tableIds.map((id) => {
        const table = tuning.tables[id];
        return (
          <Choice key={id} selected={props.value === id} onSelect={() => props.onChange(id)}>
            <span className="text-base font-semibold">{tId('table', id)}</span>
            <span className="text-sm text-muted-foreground">{tId('tableBlurb', id)}</span>
            <span className="text-xs text-muted-foreground">
              {t('table.facts', {
                wins: table.winsToWin,
                amount: table.flaskUnits / 100,
                rounds: table.maxRounds,
              })}
            </span>
          </Choice>
        );
      })}
    </ChoiceGroup>
  );
}
