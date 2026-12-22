import { z } from 'zod'
import { BPM_MAX, BPM_MIN, musicalKeySchema, NAME_MAX } from './schema'

/** A recording that the user brought along. The audio itself is stored separately. */

export const OWN_PREFIX = 'own.'
export const TAGS_MAX = 24
/** Columns of the waveform that is kept with a sample. */
export const PEAK_COLUMNS = 480

export const sampleSchema = z.object({
  /** Made from the content of the file, so the same file is never there twice. */
  id: z.string().startsWith(OWN_PREFIX).max(64),
  name: z.string().trim().min(1).max(NAME_MAX),
  /** What it is used for, like `Kicks`. Free, but the app suggests the usual ones. */
  category: z.string().trim().min(1).max(32),
  /** Folder it was imported with. */
  pack: z.string().trim().max(NAME_MAX),
  tags: z.array(z.string().trim().min(1).max(24)).max(TAGS_MAX),
  /** Where it comes from and what may be done with it, in the words of the user. */
  license: z.string().trim().max(200),
  /** Pitched samples follow the notes, others always play as they are. */
  pitched: z.boolean(),
  /** Pitch of the recording, cents behind the point. */
  root: z.number().min(0).max(127),
  key: musicalKeySchema.nullable(),
  bpm: z
    .number()
    .min(BPM_MIN / 2)
    .max(BPM_MAX * 2)
    .nullable(),
  seconds: z.number().positive(),
  /** Loudest absolute sample per column. */
  peaks: z.array(z.number().min(0)).min(1).max(PEAK_COLUMNS),
  addedAt: z.number().int().min(0),
})

export type SampleInfo = z.infer<typeof sampleSchema>

/** What the user can change about a sample. The rest follows from the file. */
export type SampleDetails = Pick<
  SampleInfo,
  'name' | 'category' | 'tags' | 'license' | 'pitched' | 'root' | 'key' | 'bpm'
>
