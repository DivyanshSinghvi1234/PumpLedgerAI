import React, { createContext, useContext, useEffect } from "react";

export type AppLanguage = "en";

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  toggleLang: () => void;
  t: (text: string) => string;
  needsLanguagePrompt: boolean;
  dismissLanguagePrompt: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => { },
  toggleLang: () => { },
  t: (text: string) => text,
  needsLanguagePrompt: false,
  dismissLanguagePrompt: () => { },
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.documentElement.lang = "en-IN";
  }, []);

  return (
    <LanguageContext.Provider
      value={{
        lang: "en",
        setLang: () => { },
        toggleLang: () => { },
        t: (text: string) => text,
        needsLanguagePrompt: false,
        dismissLanguagePrompt: () => { },
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
