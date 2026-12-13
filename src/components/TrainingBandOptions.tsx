import type { TrainingBand } from '../types/domain';
import { groupBandsByDiscipline } from '../lib/disciplines';

interface TrainingBandOptionsProps {
  trainingBands: TrainingBand[];
  labelSuffix?: string;
}

/**
 * Renders training band `<option>` elements, automatically grouped under
 * `<optgroup>` headings by discipline whenever multiple disciplines exist.
 */
export function TrainingBandOptions({
  trainingBands,
  labelSuffix = '',
}: TrainingBandOptionsProps) {
  const sections = groupBandsByDiscipline(trainingBands).filter((s) => s.bands.length > 0);
  if (sections.length <= 1) {
    return (
      <>
        {trainingBands.map((band) => (
          <option key={band.id} value={band.id}>
            {band.name}
            {labelSuffix}
          </option>
        ))}
      </>
    );
  }

  return (
    <>
      {sections.map((section) => (
        <optgroup key={section.discipline.id} label={section.discipline.label}>
          {section.bands.map((band) => (
            <option key={band.id} value={band.id}>
              {band.name}
              {labelSuffix}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
