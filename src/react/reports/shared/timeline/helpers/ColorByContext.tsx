import React, { createContext, useContext } from 'react';
import type { FC, ReactNode } from 'react';
import type { ColorBy } from './status';

const ColorByContext = createContext<ColorBy>('dates');

/** Set by each report from its `colorByObs`, so nested bars, labels and popups draw the same mode. */
export const ColorByProvider: FC<{ colorBy: ColorBy; children: ReactNode }> = ({ colorBy, children }) => (
  <ColorByContext.Provider value={colorBy}>{children}</ColorByContext.Provider>
);

/** Defaults to `'dates'` outside a provider, which is today's behavior. */
export const useColorBy = (): ColorBy => useContext(ColorByContext);
