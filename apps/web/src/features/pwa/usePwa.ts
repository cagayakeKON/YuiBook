import { createContext, createElement, type ReactNode, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import { useAccount } from '../../data/account.ts'
import { useData } from '../../data/index.ts'
import { needsSignIn, useCloud, useSync } from '../../data/sync/index.ts'
import { queue } from '../../engine/queue/index.ts'
import { type PwaController, type PwaSnapshot, pwa } from '../../platform/index.ts'
import { createDialogStore } from '../../ui/index.ts'
import { assessSyncReadiness, hasPersonalLocalData, isOnlySampleShelf, type SyncReadiness } from './syncReadiness.ts'

const PwaContext = createContext<PwaController>(pwa)

export function PwaProvider({ controller, children }: { controller: PwaController; children: ReactNode }) {
  return createElement(PwaContext.Provider, { value: controller }, children)
}

export function usePwaController(): PwaController {
  return useContext(PwaContext)
}

export function usePwa(): PwaSnapshot {
  const controller = usePwaController()
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

export function useSyncReadiness(): { readiness: SyncReadiness; hasPersonal: boolean; onlySamples: boolean; email: string | null } {
  const { here, trouble } = useAccount()
  const sync = useSync()
  const cloud = useCloud()
  const jobsMap = useStore(queue.jobs)
  const records = useData((s) => s.records)
  const online = useOnline()

  const readiness = assessSyncReadiness({
    signedIn: Boolean(here),
    expired: Boolean(here) && needsSignIn(trouble),
    online,
    sync,
    cloud: { full: cloud.full, bigCount: cloud.big.size },
    jobs: Object.values(jobsMap),
  })

  return {
    readiness,
    hasPersonal: hasPersonalLocalData(records),
    onlySamples: isOnlySampleShelf(records),
    email: here?.email ?? null,
  }
}

export const installDialog = createDialogStore<{ focusSync?: boolean } | null>()
