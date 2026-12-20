import { createContext, useContext } from 'react';
import { messages, type Messages } from '../i18n';

/** The strings of the language the interface is in. */
export const MessagesContext = createContext<Messages>(messages.en);

export const useMessages = (): Messages => useContext(MessagesContext);
