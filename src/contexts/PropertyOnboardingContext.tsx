/**
 * Property Onboarding Context
 * Stato del wizard per nuova struttura host (8 step).
 * Usato anche dall'onboarding host (OnboardingStack): i dati restano in memoria e la struttura
 * viene creata una sola volta con POST /api/properties/create (vedi HostBasePriceScreen).
 * collaborationMode / whoToHost / kolbedProgram / paidCollab* non hanno colonne in produzione:
 * per ora restano solo nello stato dell'app.
 *
 * Persistenza (SPEC §10 n. 16): con `persistKey` (onboarding host: hostOnboardingPersistKey(userId))
 * lo stato, compreso propertyId, viene salvato in AsyncStorage e riletto all'avvio, così chi chiude
 * l'app a metà riprende dal punto giusto e una struttura già creata non viene ricreata.
 * Ogni accesso allo storage è in try/catch: se fallisce si resta con lo stato in memoria.
 */

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StructureTypeKey } from '../constants/propertyOnboarding';
import type { AmenityKey } from '../constants/propertyOnboarding';

export type CollaborationMode = 'approve_first_5' | 'instant';
export type FirstGuestType = 'any_creator' | 'verified_creator';
export type KolbedProgram = 'kolbed_100' | 'gigo_50' | 'paid_collab';

export interface PropertyOnboardingState {
  step: number;
  propertyId: string | null;
  structureType: StructureTypeKey | null;
  propertyTitle: string;
  /** Via e numero civico (address è obbligatorio per /api/properties/create) */
  address: string;
  city: string;
  country: string;
  guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities: AmenityKey[];
  images: string[];
  coverIndex: number;
  collaborationMode: CollaborationMode | null;
  whoToHost: FirstGuestType | null;
  basePriceWeekday: number;
  weekendSupplementPercent: number;
  kolbedProgram: KolbedProgram | null;
  paidCollabMin: number | null;
  paidCollabMax: number | null;
}

const initialState: PropertyOnboardingState = {
  step: 1,
  propertyId: null,
  structureType: null,
  propertyTitle: '',
  address: '',
  city: '',
  country: 'IT',
  guests: 2,
  bedrooms: 1,
  beds: 1,
  bathrooms: 1,
  amenities: [],
  images: [],
  coverIndex: 0,
  collaborationMode: null,
  whoToHost: null,
  basePriceWeekday: 0,
  weekendSupplementPercent: 0,
  kolbedProgram: null,
  paidCollabMin: null,
  paidCollabMax: null,
};

/** Chiave AsyncStorage dello stato dell'onboarding host, per utente. */
export function hostOnboardingPersistKey(userId: string): string {
  return `nomadiqe.hostOnboarding.${userId}`;
}

const NULLABLE_STRING_KEYS = ['propertyId', 'structureType', 'collaborationMode', 'whoToHost', 'kolbedProgram'] as const;
const STRING_KEYS = ['propertyTitle', 'address', 'city', 'country'] as const;
const NUMBER_KEYS = [
  'step',
  'guests',
  'bedrooms',
  'beds',
  'bathrooms',
  'coverIndex',
  'basePriceWeekday',
  'weekendSupplementPercent',
] as const;
const NULLABLE_NUMBER_KEYS = ['paidCollabMin', 'paidCollabMax'] as const;

/** Stato salvato → stato valido (campi sconosciuti o di tipo sbagliato ignorati). */
function sanitizePersisted(raw: unknown): PropertyOnboardingState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out: PropertyOnboardingState = { ...initialState };
  const target = out as unknown as Record<string, unknown>;
  for (const key of NULLABLE_STRING_KEYS) {
    const v = src[key];
    if (v === null || (typeof v === 'string' && v.trim())) target[key] = v;
  }
  for (const key of STRING_KEYS) {
    const v = src[key];
    if (typeof v === 'string') target[key] = v;
  }
  for (const key of NUMBER_KEYS) {
    const v = src[key];
    if (typeof v === 'number' && Number.isFinite(v)) target[key] = v;
  }
  for (const key of NULLABLE_NUMBER_KEYS) {
    const v = src[key];
    if (v === null || (typeof v === 'number' && Number.isFinite(v))) target[key] = v;
  }
  if (Array.isArray(src.amenities)) {
    out.amenities = src.amenities.filter((a): a is AmenityKey => typeof a === 'string');
  }
  if (Array.isArray(src.images)) {
    out.images = src.images.filter((u): u is string => typeof u === 'string' && !!u);
  }
  out.step = Math.max(1, Math.min(8, Math.round(out.step)));
  out.coverIndex = Math.max(0, Math.min(out.coverIndex, Math.max(0, out.images.length - 1)));
  return out;
}

/** Legge lo stato salvato (null se assente, illeggibile o storage non disponibile). */
export async function readPersistedPropertyOnboarding(persistKey: string): Promise<PropertyOnboardingState | null> {
  try {
    const raw = await AsyncStorage.getItem(persistKey);
    if (!raw) return null;
    return sanitizePersisted(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Cancella lo stato salvato (best effort). */
export async function clearPersistedPropertyOnboarding(persistKey: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(persistKey);
  } catch {
    // ignore
  }
}

type PropertyOnboardingContextType = {
  state: PropertyOnboardingState;
  /** true quando lo stato salvato (se c'è persistKey) è stato riletto */
  hydrated: boolean;
  setStep: (step: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  setStructureType: (type: StructureTypeKey | null) => void;
  setPropertyTitle: (title: string) => void;
  setLocation: (city: string, country: string) => void;
  setAddress: (address: string) => void;
  setBasicInfo: (data: { guests?: number; bedrooms?: number; beds?: number; bathrooms?: number }) => void;
  setWeekendSupplementPercent: (percent: number) => void;
  toggleAmenity: (key: AmenityKey) => void;
  setImages: (urls: string[]) => void;
  setCoverIndex: (index: number) => void;
  setCollaborationMode: (mode: CollaborationMode | null) => void;
  setWhoToHost: (type: FirstGuestType | null) => void;
  setBasePriceWeekday: (value: number) => void;
  setKolbedProgram: (program: KolbedProgram | null) => void;
  setPaidCollabBudget: (min: number | null, max: number | null) => void;
  setPropertyId: (id: string | null) => void;
  reset: () => void;
};

const PropertyOnboardingContext = createContext<PropertyOnboardingContextType | undefined>(undefined);

export function PropertyOnboardingProvider({
  children,
  persistKey,
}: {
  children: React.ReactNode;
  /** Se presente lo stato viene salvato/riletto da AsyncStorage con questa chiave */
  persistKey?: string | null;
}) {
  const [state, setState] = useState<PropertyOnboardingState>(initialState);
  const [hydrated, setHydrated] = useState(!persistKey);
  /** Chiave per cui la rilettura è terminata: prima non si salva (non si sovrascrive lo stato salvato) */
  const hydratedKeyRef = useRef<string | null>(null);

  // Rilettura dello stato salvato (una volta per chiave)
  useEffect(() => {
    let cancelled = false;
    hydratedKeyRef.current = null;
    if (!persistKey) {
      setHydrated(true);
      return;
    }
    setHydrated(false);
    readPersistedPropertyOnboarding(persistKey).then((saved) => {
      if (cancelled) return;
      // Un passo già fatto in questa sessione (es. struttura appena creata) ha la precedenza
      if (saved) {
        setState((current) =>
          current === initialState ? saved : { ...current, propertyId: current.propertyId ?? saved.propertyId }
        );
      }
      hydratedKeyRef.current = persistKey;
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, [persistKey]);

  // Salvataggio a ogni modifica, dopo la rilettura
  useEffect(() => {
    if (!persistKey || hydratedKeyRef.current !== persistKey) return;
    const payload = JSON.stringify(state);
    AsyncStorage.setItem(persistKey, payload).catch(() => {
      // storage non disponibile: lo stato resta in memoria
    });
  }, [persistKey, state, hydrated]);

  const setStep = useCallback((step: number) => {
    setState((s) => ({ ...s, step: Math.max(1, Math.min(8, step)) }));
  }, []);

  const nextStep = useCallback(() => {
    setState((s) => ({ ...s, step: Math.min(8, s.step + 1) }));
  }, []);

  const prevStep = useCallback(() => {
    setState((s) => ({ ...s, step: Math.max(1, s.step - 1) }));
  }, []);

  const setStructureType = useCallback((structureType: StructureTypeKey | null) => {
    setState((s) => ({ ...s, structureType }));
  }, []);

  const setPropertyTitle = useCallback((propertyTitle: string) => {
    setState((s) => ({ ...s, propertyTitle }));
  }, []);

  const setLocation = useCallback((city: string, country: string) => {
    setState((s) => ({ ...s, city, country }));
  }, []);

  const setAddress = useCallback((address: string) => {
    setState((s) => ({ ...s, address }));
  }, []);

  const setWeekendSupplementPercent = useCallback((weekendSupplementPercent: number) => {
    setState((s) => ({ ...s, weekendSupplementPercent }));
  }, []);

  const setBasicInfo = useCallback(
    (data: { guests?: number; bedrooms?: number; beds?: number; bathrooms?: number }) => {
      setState((s) => ({
        ...s,
        ...(data.guests !== undefined && { guests: Math.max(1, data.guests) }),
        ...(data.bedrooms !== undefined && { bedrooms: Math.max(0, data.bedrooms) }),
        ...(data.beds !== undefined && { beds: Math.max(1, data.beds) }),
        ...(data.bathrooms !== undefined && { bathrooms: Math.max(1, data.bathrooms) }),
      }));
    },
    []
  );

  const toggleAmenity = useCallback((key: AmenityKey) => {
    setState((s) => ({
      ...s,
      amenities: s.amenities.includes(key) ? s.amenities.filter((a) => a !== key) : [...s.amenities, key],
    }));
  }, []);

  const setImages = useCallback((images: string[]) => {
    setState((s) => ({ ...s, images, coverIndex: Math.min(s.coverIndex, Math.max(0, images.length - 1)) }));
  }, []);

  const setCoverIndex = useCallback((coverIndex: number) => {
    setState((s) => ({ ...s, coverIndex }));
  }, []);

  const setCollaborationMode = useCallback((collaborationMode: CollaborationMode | null) => {
    setState((s) => ({ ...s, collaborationMode }));
  }, []);

  const setWhoToHost = useCallback((whoToHost: FirstGuestType | null) => {
    setState((s) => ({ ...s, whoToHost }));
  }, []);

  const setBasePriceWeekday = useCallback((basePriceWeekday: number) => {
    setState((s) => ({ ...s, basePriceWeekday }));
  }, []);

  const setKolbedProgram = useCallback((kolbedProgram: KolbedProgram | null) => {
    setState((s) => ({ ...s, kolbedProgram }));
  }, []);

  const setPaidCollabBudget = useCallback((paidCollabMin: number | null, paidCollabMax: number | null) => {
    setState((s) => ({ ...s, paidCollabMin, paidCollabMax }));
  }, []);

  const setPropertyId = useCallback((propertyId: string | null) => {
    setState((s) => ({ ...s, propertyId }));
  }, []);

  const reset = useCallback(() => {
    setState(initialState);
    if (persistKey) void clearPersistedPropertyOnboarding(persistKey);
  }, [persistKey]);

  const value: PropertyOnboardingContextType = {
    state,
    hydrated,
    setStep,
    nextStep,
    prevStep,
    setStructureType,
    setPropertyTitle,
    setLocation,
    setAddress,
    setBasicInfo,
    setWeekendSupplementPercent,
    toggleAmenity,
    setImages,
    setCoverIndex,
    setCollaborationMode,
    setWhoToHost,
    setBasePriceWeekday,
    setKolbedProgram,
    setPaidCollabBudget,
    setPropertyId,
    reset,
  };

  return (
    <PropertyOnboardingContext.Provider value={value}>
      {children}
    </PropertyOnboardingContext.Provider>
  );
}

export function usePropertyOnboarding() {
  const ctx = useContext(PropertyOnboardingContext);
  if (ctx === undefined) throw new Error('usePropertyOnboarding must be used within PropertyOnboardingProvider');
  return ctx;
}
