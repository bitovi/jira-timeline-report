import React from 'react';
import { render } from '@testing-library/react';

import { ReportControls } from './ReportControls';

let primaryReportType = 'custom';
vi.mock('./hooks/usePrimaryReportType', () => ({
  usePrimaryReportType: () => [primaryReportType, () => {}],
}));
vi.mock('./components/SelectReportType', () => ({ default: () => <div data-testid="report-type" /> }));

describe('<ReportControls>', () => {
  // Custom reports draw their own page; the shared controls would change nothing they show.
  it('renders no controls for a custom report', () => {
    primaryReportType = 'custom';
    const { container } = render(<ReportControls />);

    expect(container).toBeEmptyDOMElement();
  });

  it('still renders the report type selector for other reports', () => {
    primaryReportType = 'report-of-reports';
    const { getByTestId } = render(<ReportControls />);

    expect(getByTestId('report-type')).toBeInTheDocument();
  });
});
