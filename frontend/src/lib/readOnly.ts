import { createContext, useContext } from 'react';

/** True while Raahi support is viewing the school read-only. Buttons that change things turn off. */
export const ReadOnlyContext = createContext(false);
export const useReadOnly = () => useContext(ReadOnlyContext);
