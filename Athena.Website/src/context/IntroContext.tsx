import React, { createContext, useContext, useState } from 'react';

interface IntroContextValue {
  /** True while fullscreen sky intro occupies viewport before entering dark main site. */
  introBlocking: boolean;
  setIntroBlocking: (blocking: boolean) => void;
  /** True after user clicks Explore or scrolls out of sky intro (shows Navbar & main sections cleanly). */
  siteEntered: boolean;
  setSiteEntered: (entered: boolean) => void;
}

const IntroContext = createContext<IntroContextValue>({
  introBlocking: false,
  setIntroBlocking: () => {},
  siteEntered: true,
  setSiteEntered: () => {},
});

function isInitialHomeSkyRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/' && !window.location.hash;
}

export const IntroProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [introBlocking, setIntroBlocking] = useState<boolean>(isInitialHomeSkyRoute);
  const [siteEntered, setSiteEntered] = useState<boolean>(() => !isInitialHomeSkyRoute());

  return (
    <IntroContext.Provider
      value={{ introBlocking, setIntroBlocking, siteEntered, setSiteEntered }}
    >
      {children}
    </IntroContext.Provider>
  );
};

export function useIntroContext(): IntroContextValue {
  return useContext(IntroContext);
}
