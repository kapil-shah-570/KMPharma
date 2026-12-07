import { create } from "zustand"

/** UI-only state. Cart contents are always server-owned. */
export const useCartUI = create<{ open: boolean; setOpen: (o: boolean) => void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }))

