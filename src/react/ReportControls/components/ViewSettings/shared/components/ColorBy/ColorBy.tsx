import type { FC } from 'react';
import React, { useId } from 'react';
import Select from '@atlaskit/select';
import VisuallyHidden from '@atlaskit/visually-hidden';

import { useRouteData } from '../../../../../../hooks/useRouteData';

/** See spec/047-status-timing-mismatch/proposal-b.md. */
export const colorByOptions = [
  { label: 'Dates', value: 'dates' },
  { label: 'Jira status', value: 'jira' },
];

const ColorBy: FC = () => {
  const id = useId();
  const [colorBy, setColorBy] = useRouteData<string>('colorBy');
  const selected = colorByOptions.find(({ value }) => value === colorBy) ?? colorByOptions[0];

  return (
    <div className="flex items-center gap-2">
      <VisuallyHidden>
        <label htmlFor={id}>Color by</label>
      </VisuallyHidden>
      <Select
        inputId={id}
        className="flex-1"
        options={colorByOptions}
        value={selected}
        onChange={(option) => setColorBy(option?.value ?? 'dates')}
      />
    </div>
  );
};

export default ColorBy;
