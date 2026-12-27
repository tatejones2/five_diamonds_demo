import type { AdminHomepagePhoto, HomepagePhotoUpdate } from '@fd/shared';
import { PHOTO_MAX_BYTES, PHOTO_TYPES } from '@fd/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, FormError, LiveRegion, PageHeader, SkeletonList, TextField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

const KEY = ['admin-homepage-photos'];
const URL_ = '/admin/homepage-photos';
const altHint = "Optional. Say what's in the photo, for people using a screen reader. Visitors won't see it on the page.";

/** Every change returns the new list, and the homepage's copy is fetched again. */
function usePhotoMutation<T>(fn: (input: T) => Promise<AdminHomepagePhoto[]>, done?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (list) => {
      qc.setQueryData(KEY, list);
      void qc.invalidateQueries({ queryKey: ['homepage-photos'] });
      done?.();
    },
  });
}

export function HomepagePhotos() {
  const q = useQuery({ queryKey: KEY, queryFn: () => api<AdminHomepagePhoto[]>(URL_) });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AdminHomepagePhoto | null>(null);
  const [deleting, setDeleting] = useState<AdminHomepagePhoto | null>(null);
  const [said, setSaid] = useState('');
  const order = usePhotoMutation((ids: string[]) => api(`${URL_}/order`, { method: 'PUT', body: { ids } }));
  const update = usePhotoMutation(({ id, ...body }: HomepagePhotoUpdate & { id: string }) => api(`${URL_}/${id}`, { method: 'PATCH', body }));
  const remove = usePhotoMutation((id: string) => api(`${URL_}/${id}`, { method: 'DELETE' }), () => setDeleting(null));
  if (q.isPending) return <SkeletonList />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const photos = q.data;
  const busy = order.isPending || update.isPending;
  const demos = photos.filter((p) => p.isDemo).length;

  const move = (i: number, by: number) => {
    const to = i + by;
    if (busy || to < 0 || to >= photos.length) return;
    const ids = photos.map((p) => p.id);
    [ids[i], ids[to]] = [ids[to]!, ids[i]!];
    order.mutate(ids, { onSuccess: () => setSaid(`Moved to position ${to + 1} of ${ids.length}`) });
  };

  return (
    <>
      <PageHeader title="Homepage photos" description="The slideshow at the top of the homepage. Changes show up there right away." actions={<Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Add photos</Button>} />
      <LiveRegion message={said} />
      <FormError error={order.error ?? update.error} />
      {demos > 0 && <p className="mb-4 text-sm text-ink-muted">{demos === 1 ? '1 photo is' : `${demos} photos are`} marked Demo photo. Remove {demos === 1 ? 'it' : 'them'} before launch.</p>}
      {photos.length === 0 ? <EmptyState title="No photos yet">The homepage shows the logo until you add one.</EmptyState> : (
        <ol className="divide-y divide-line border-y border-line">
          {photos.map((p, i) => {
            const name = p.altText || `Photo ${i + 1}`;
            return (
            <li key={p.id} className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center">
              <img src={p.sizes[0]!.url} alt="" loading="lazy" className={`aspect-[4/3] w-full rounded-lg object-cover sm:w-40 ${p.isVisible ? '' : 'opacity-50'}`} style={{ objectPosition: `${p.focusX}% ${p.focusY}%` }} />
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{i + 1}. {p.altText || <span className="font-normal text-ink-muted">No description</span>}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {p.isVisible ? <Badge tone="ok">On homepage</Badge> : <Badge>Hidden</Badge>}
                  {p.isDemo && <Badge tone="warn">Demo photo</Badge>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {/* aria-disabled, not disabled: a disabled button would drop keyboard focus at the top or bottom. */}
                  <Button variant="secondary" className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60" aria-disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden /> Move up<span className="sr-only">: {name}</span></Button>
                  <Button variant="secondary" className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60" aria-disabled={i === photos.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden /> Move down<span className="sr-only">: {name}</span></Button>
                  <Button variant="secondary" onClick={() => setEditing(p)}>Edit<span className="sr-only">: {name}</span></Button>
                  <Button variant="secondary" onClick={() => !busy && update.mutate({ id: p.id, version: p.version, isVisible: !p.isVisible })}>{p.isVisible ? 'Hide' : 'Show'}<span className="sr-only">: {name}</span></Button>
                  <Button variant="ghost" onClick={() => (remove.reset(), setDeleting(p))}>Delete<span className="sr-only">: {name}</span></Button>
                </div>
              </div>
            </li>
            );
          })}
        </ol>
      )}
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {editing && <EditDialog p={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Dialog
          open
          onClose={() => setDeleting(null)}
          title="Delete this photo?"
          footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" onClick={() => remove.mutate(deleting.id)} loading={remove.isPending}>Delete photo</Button></>}
        >
          <FormError error={remove.error} />
          <img src={deleting.sizes[0]!.url} alt="" className="max-h-60 w-full rounded-lg object-contain" />
          <p className="mt-3">{deleting.altText ? `"${deleting.altText}"` : 'This photo'} will be deleted for good. To take it off the homepage but keep it, hide it instead.</p>
        </Dialog>
      )}
    </>
  );
}

interface Pick {
  id: number;
  file: File;
  url: string;
  altText: string;
  isDemo: boolean;
  error: string | null;
}
let nextId = 0;

function checkFile(f: File): string | null {
  if (f.size > PHOTO_MAX_BYTES) return 'That photo is too large. The limit is 15 MB.';
  if (/hei[cf]$/i.test(f.type) || /\.hei[cf]$/i.test(f.name)) return "iPhone HEIC photos can't be used here. Save or export it as a JPG and upload that.";
  return PHOTO_TYPES.includes(f.type) ? null : "That file isn't a JPG, PNG or WebP photo.";
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const [picks, setPicks] = useState<Pick[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const edit = (id: number, change: Partial<Pick>) => setPicks((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const drop = (id: number) => setPicks((list) => list.filter((p) => p.id !== id));

  const qc = useQueryClient();
  const upload = useMutation({
    // One at a time: each photo succeeds or fails alone, and the order stays as chosen.
    mutationFn: async () => {
      let left = 0;
      for (const p of picks) {
        const bad = checkFile(p.file);
        try {
          if (bad) throw new Error(bad);
          const form = new FormData();
          form.set('altText', p.altText);
          form.set('isDemo', String(p.isDemo));
          form.set('file', p.file);
          qc.setQueryData(KEY, await api<AdminHomepagePhoto[]>(URL_, { form }));
          drop(p.id);
        } catch (e) {
          left++;
          edit(p.id, { error: bad ?? errorMessage(e) });
        }
      }
      return left;
    },
    onSuccess: (left) => {
      void qc.invalidateQueries({ queryKey: ['homepage-photos'] });
      if (!left) onClose();
    },
  });

  return (
    <Dialog
      open
      wide
      onClose={() => !upload.isPending && onClose()}
      title="Add photos"
      footer={<><Button variant="secondary" onClick={onClose} disabled={upload.isPending}>Cancel</Button><Button onClick={() => upload.mutate()} loading={upload.isPending} disabled={!picks.length}>Upload{picks.length > 1 ? ` ${picks.length} photos` : ''}</Button></>}
    >
      <div className="space-y-5">
        <FormError error={upload.error} />
        <div>
          <input
            ref={input}
            type="file"
            multiple
            accept={PHOTO_TYPES.join(',')}
            className="sr-only"
            tabIndex={-1}
            aria-label="Photos to upload"
            onChange={(e) => {
              const added = [...(e.target.files ?? [])].map((file) => ({ id: nextId++, file, url: URL.createObjectURL(file), altText: '', isDemo: false, error: checkFile(file) }));
              urls.current.push(...added.map((p) => p.url));
              setPicks((list) => [...list, ...added]);
              e.target.value = '';
            }}
          />
          <Button variant="secondary" onClick={() => input.current?.click()} disabled={upload.isPending}><Plus className="size-4" aria-hidden /> Choose photos</Button>
          <p className="mt-2 text-sm text-ink-muted">JPG, PNG or WebP, up to 15 MB each. Wide photos at least 1920 pixels across look best. Location and camera details are removed. Keep your own originals.</p>
        </div>
        <ul className="space-y-5">
          {picks.map((p) => (
            <li key={p.id} className="flex flex-col gap-4 border-t border-line pt-5 sm:flex-row">
              {!p.error && <img src={p.url} alt="" className="aspect-[4/3] w-full rounded-lg object-cover sm:w-40 sm:self-start" />}
              <div className="min-w-0 flex-1 space-y-3">
                <p className="break-all text-sm text-ink-muted">{p.file.name}</p>
                {p.error && <p role="alert" className="text-sm font-medium text-danger">{p.error}</p>}
                <TextField label="Description" maxLength={200} hint={altHint} value={p.altText} onChange={(e) => edit(p.id, { altText: e.target.value })} />
                <Checkbox label="Demo photo" hint="Only shown here, so placeholders are easy to find before launch." checked={p.isDemo} onChange={(e) => edit(p.id, { isDemo: e.target.checked })} />
                <Button variant="ghost" size="sm" onClick={() => drop(p.id)} disabled={upload.isPending}>Remove<span className="sr-only"> {p.file.name}</span></Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

function EditDialog({ p, onClose }: { p: AdminHomepagePhoto; onClose: () => void }) {
  const [f, setF] = useState({ altText: p.altText, isDemo: p.isDemo, focusX: p.focusX, focusY: p.focusY });
  const save = usePhotoMutation(() => api(`${URL_}/${p.id}`, { method: 'PATCH', body: { ...f, version: p.version } }), onClose);
  const src = (p.sizes[1] ?? p.sizes[0]!).url;
  const position = { objectPosition: `${f.focusX}% ${f.focusY}%` };
  const slider = (label: string, k: 'focusX' | 'focusY') => (
    <label className="block text-sm font-semibold">
      {label}
      <input type="range" min={0} max={100} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} className="mt-1 block h-8 w-full accent-brand-sky-ink" />
    </label>
  );
  return (
    <Dialog open wide onClose={onClose} title="Edit photo" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button></>}>
      <div className="space-y-5">
        <FormError error={save.error} />
        <TextField label="Description" maxLength={200} hint={altHint} value={f.altText} onChange={(e) => setF({ ...f, altText: e.target.value })} />
        <Checkbox label="Demo photo" hint="Only shown here, so placeholders are easy to find before launch." checked={f.isDemo} onChange={(e) => setF({ ...f, isDemo: e.target.checked })} />
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Part to keep in view</legend>
          <p className="text-sm text-ink-muted">Tap the most important spot, or use the sliders. The previews show how it's cropped.</p>
          <div
            className="relative mx-auto w-fit cursor-crosshair"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const at = (v: number, size: number) => Math.min(100, Math.max(0, Math.round((v / size) * 100)));
              setF({ ...f, focusX: at(e.clientX - r.left, r.width), focusY: at(e.clientY - r.top, r.height) });
            }}
          >
            <img src={src} alt="" className="max-h-72 max-w-full rounded-lg" />
            <span aria-hidden className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-brand-flame bg-surface/60 ring-2 ring-ink" style={{ left: `${f.focusX}%`, top: `${f.focusY}%` }} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {slider('Left to right', 'focusX')}
            {slider('Top to bottom', 'focusY')}
          </div>
        </fieldset>
        <div className="grid items-start gap-4 sm:grid-cols-[2fr_1fr]">
          <figure>
            <figcaption className="mb-1 text-sm font-semibold">Desktop</figcaption>
            <img src={src} alt="" className="aspect-[21/9] w-full rounded-lg object-cover" style={position} />
          </figure>
          <figure>
            <figcaption className="mb-1 text-sm font-semibold">Phone</figcaption>
            <img src={src} alt="" className="aspect-[4/3] w-full max-w-60 rounded-lg object-cover" style={position} />
          </figure>
        </div>
      </div>
    </Dialog>
  );
}
