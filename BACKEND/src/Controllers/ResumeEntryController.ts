// List, add, edit and delete handlers for a student's saved resume
// entries (projects or research). Mounted behind RequireStudent; the
// student id always comes from the login token, never from the request.
import type { Request, Response } from "express";
import { ENTRY_LIMITS, parseEntryInput, type EntryStore } from "../Models/ResumeEntriesModel.js";

const parseId = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// noun: "project" or "research"; plural: "projects" or "research"
export function entryController(store: EntryStore, noun: string, plural: string) {
  const Noun = noun[0]!.toUpperCase() + noun.slice(1);
  return {
    async list(req: Request, res: Response) {
      try {
        res.json(await store.list(req.user!.userId));
      } catch (e) {
        console.error(`Failed to load ${plural}:`, e);
        res.status(500).json({ error: `Couldn't load your ${plural}.` });
      }
    },

    async add(req: Request, res: Response) {
      const parsed = parseEntryInput(req.body, noun);
      if ("error" in parsed) return res.status(400).json({ error: parsed.error });
      try {
        const studentId = req.user!.userId;
        if ((await store.count(studentId)) >= ENTRY_LIMITS.maxEntries) {
          return res.status(400).json({
            error: `You can save up to ${ENTRY_LIMITS.maxEntries} ${plural}. Delete one to add another.`,
          });
        }
        res.status(201).json(await store.create(studentId, parsed.input));
      } catch (e) {
        console.error(`Failed to add ${noun}:`, e);
        res.status(500).json({ error: `Couldn't save your ${noun}.` });
      }
    },

    async edit(req: Request, res: Response) {
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: `Invalid ${noun} id.` });
      const parsed = parseEntryInput(req.body, noun);
      if ("error" in parsed) return res.status(400).json({ error: parsed.error });
      try {
        const entry = await store.update(req.user!.userId, id, parsed.input);
        if (!entry) return res.status(404).json({ error: `${Noun} not found.` });
        res.json(entry);
      } catch (e) {
        console.error(`Failed to update ${noun}:`, e);
        res.status(500).json({ error: `Couldn't save your ${noun}.` });
      }
    },

    async remove(req: Request, res: Response) {
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: `Invalid ${noun} id.` });
      try {
        if (!(await store.remove(req.user!.userId, id)))
          return res.status(404).json({ error: `${Noun} not found.` });
        res.status(204).end();
      } catch (e) {
        console.error(`Failed to delete ${noun}:`, e);
        res.status(500).json({ error: `Couldn't delete your ${noun}.` });
      }
    },
  };
}
