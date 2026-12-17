import React, { createContext, useContext, useEffect, useState } from "react";
import { getCurrentUser } from "@/features/auth/services/authService";
import { translateText, type AppLanguage } from "./translations";

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  toggleLang: () => void;
  t: (text: string) => string;
  needsLanguagePrompt: boolean;
  dismissLanguagePrompt: () => void;
}

const FALLBACK_KEY = "pumpledger_lang_default";

function getUserLangKey(): string {
  const user = getCurrentUser();
  return user?.uuid ? `pumpledger_lang_${user.uuid}` : FALLBACK_KEY;
}

function readStoredLang(): AppLanguage {
  try {
    const saved = localStorage.getItem(getUserLangKey());
    if (saved === "hi" || saved === "hinglish" || saved === "en") {
      return saved;
    }
  } catch {
    // ignore
  }
  return "en";
}

function hasChosenLanguageForCurrentUser(): boolean {
  const user = getCurrentUser();
  if (!user?.uuid) return true;
  try {
    return localStorage.getItem(getUserLangKey()) !== null ||
      localStorage.getItem(`pumpledger_lang_dismissed_${user.uuid}`) === "true";
  } catch {
    return true;
  }
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  toggleLang: () => {},
  t: (text: string) => text,
  needsLanguagePrompt: false,
  dismissLanguagePrompt: () => {},
});

// Stores original English text and last translated text per DOM node so dynamic React updates translate accurately.
const originalTextMap = new WeakMap<Text, string>();
const lastTranslatedMap = new WeakMap<Text, string>();

function translateTextNode(node: Text, lang: AppLanguage) {
  const parent = node.parentElement;
  if (!parent) return;
  const tag = parent.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA" || tag === "CODE" || tag === "PRE") {
    return;
  }
  if (parent.closest("[data-no-translate='true']")) return;

  const currentVal = node.nodeValue ?? "";
  const lastTranslated = lastTranslatedMap.get(node);

  // If React updated this node with fresh content that isn't our own translation, capture the new English original
  if (!originalTextMap.has(node) || (lastTranslated !== undefined && currentVal !== lastTranslated && currentVal !== originalTextMap.get(node))) {
    originalTextMap.set(node, currentVal);
  }

  const orig = originalTextMap.get(node) ?? currentVal;
  if (lang === "en") {
    if (node.nodeValue !== orig) {
      node.nodeValue = orig;
    }
    lastTranslatedMap.delete(node);
    return;
  }

  const trimmed = orig.trim();
  if (!trimmed) return;
  const translated = translateText(trimmed, lang);
  if (translated && translated !== trimmed) {
    const leading = orig.match(/^\s*/)?.[0] ?? "";
    const trailing = orig.match(/\s*$/)?.[0] ?? "";
    const nextVal = `${leading}${translated}${trailing}`;
    lastTranslatedMap.set(node, nextVal);
    if (node.nodeValue !== nextVal) {
      node.nodeValue = nextVal;
    }
  } else if (node.nodeValue !== orig) {
    node.nodeValue = orig;
    lastTranslatedMap.delete(node);
  }
}

function walkAndTranslate(root: Node, lang: AppLanguage) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    translateTextNode(cur as Text, lang);
  }
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => readStoredLang());
  const [needsLanguagePrompt, setNeedsLanguagePrompt] = useState<boolean>(
    () => !hasChosenLanguageForCurrentUser()
  );

  // Reload per-user language on login / user switch
  useEffect(() => {
    const onUserChanged = () => {
      setLangState(readStoredLang());
      setNeedsLanguagePrompt(!hasChosenLanguageForCurrentUser());
    };
    window.addEventListener("pumpledger:user-changed", onUserChanged);
    window.addEventListener("storage", onUserChanged);
    return () => {
      window.removeEventListener("pumpledger:user-changed", onUserChanged);
      window.removeEventListener("storage", onUserChanged);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "hi" ? "hi" : "en-IN";
    try {
      const user = getCurrentUser();
      if (user?.uuid || localStorage.getItem(FALLBACK_KEY) !== null || lang !== "en") {
        localStorage.setItem(getUserLangKey(), lang);
      }
    } catch {
      // ignore storage errors
    }

    const root = document.getElementById("root");
    if (!root) return;

    walkAndTranslate(root, lang);

    if (lang === "en") return;

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData" && m.target.nodeType === Node.TEXT_NODE) {
          translateTextNode(m.target as Text, lang);
        }
        m.addedNodes.forEach((n) => {
          if (n.nodeType === Node.TEXT_NODE) {
            translateTextNode(n as Text, lang);
          } else if (n.nodeType === Node.ELEMENT_NODE) {
            walkAndTranslate(n, lang);
          }
        });
      }
    });

    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [lang]);

  const setLang = (next: AppLanguage) => {
    try {
      localStorage.setItem(getUserLangKey(), next);
    } catch {
      // ignore
    }
    setLangState(next);
    setNeedsLanguagePrompt(false);
  };

  const toggleLang = () => {
    const order: AppLanguage[] = ["en", "hinglish", "hi"];
    const idx = order.indexOf(lang);
    setLang(order[(idx + 1) % order.length]);
  };

  const dismissLanguagePrompt = () => {
    const user = getCurrentUser();
    if (user?.uuid) {
      try {
        localStorage.setItem(`pumpledger_lang_dismissed_${user.uuid}`, "true");
      } catch {
        // ignore
      }
    }
    setNeedsLanguagePrompt(false);
  };

  const t = (text: string): string => translateText(text, lang);

  return (
    <LanguageContext.Provider
      value={{ lang, setLang, toggleLang, t, needsLanguagePrompt, dismissLanguagePrompt }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
