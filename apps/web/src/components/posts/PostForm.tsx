import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { ApiError } from '../../api/client';
import {
  mapPostFieldError,
  validatePostInput,
  type Post,
  type PostFormValues,
  type PostInput,
} from '../../api/posts';
import { Button } from '../ui/form/button';
import { Input } from '../ui/form/input';
import { Select } from '../ui/form/select';
import { Textarea } from '../ui/form/textarea';

function toDateTimeLocal(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PostForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Post | null;
  submitLabel: string;
  onSubmit: (payload: PostInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const form = useForm<PostFormValues>({
    defaultValues: {
      title: initial?.title ?? '',
      content: initial?.content ?? '',
      state: initial?.state === 'QUEUE' ? 'QUEUE' : 'DRAFT',
      publishAt: toDateTimeLocal(initial?.publishAt),
    },
  });
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const handleSubmit: SubmitHandler<PostFormValues> = async (values) => {
    setGeneralError(null);
    form.clearErrors(['title', 'content', 'publishAt']);
    const { errors, payload } = validatePostInput(values);
    if (errors.content) form.setError('content', { message: errors.content });
    if (errors.title) form.setError('title', { message: errors.title });
    if (errors.publishAt) form.setError('publishAt', { message: errors.publishAt });
    if (!payload) return;

    setSubmitting(true);
    try {
      await onSubmit(payload);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      const fieldErrors = mapPostFieldError(apiError);
      if (fieldErrors) {
        for (const [field, message] of Object.entries(fieldErrors)) {
          form.setError(field as keyof PostFormValues, { message });
        }
      } else {
        setGeneralError(apiError.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={form.handleSubmit(handleSubmit)} className="flex flex-col gap-4">
        <Input
          name="title"
          label="Judul (opsional)"
          type="text"
          placeholder="Judul singkat untuk memudahkan pencarian"
        />
        <Textarea
          name="content"
          label="Konten postingan"
          placeholder="Tulis konten yang ingin Anda terbitkan…"
        />
        <Select name="state" label="Status">
          <option value="DRAFT">Draf</option>
          <option value="QUEUE">Terjadwal</option>
        </Select>
        <Input
          name="publishAt"
          label="Tanggal dan jam terbit"
          type="datetime-local"
        />

        {generalError && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
          >
            <p>{generalError}</p>
            <Button
              type="button"
              secondary
              disabled={submitting}
              onClick={form.handleSubmit(handleSubmit)}
            >
              Coba lagi
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={submitting} disabled={submitting}>
            {submitLabel}
          </Button>
          {onCancel && (
            <Button type="button" secondary disabled={submitting} onClick={onCancel}>
              Batal
            </Button>
          )}
        </div>
        {submitting && (
          <p role="status" aria-live="polite" className="text-sm text-ink-muted">
            Sedang menyimpan postingan…
          </p>
        )}
      </form>
    </FormProvider>
  );
}
