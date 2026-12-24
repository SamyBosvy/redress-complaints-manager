import { createContext } from 'react';
export const FieldContext = createContext<string | undefined>(undefined);
/** True while the surrounding field shows a validation message (its id is `<field id>-error`). */
export const FieldErrorContext = createContext(false);
