import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { ApiError } from '../../api/client';
import {
  fromIsoToDateTimeLocal,
  mapPostFieldError,
  POST_TYPE_LABELS,
  POST_TYPES,
  validatePostForm,
  type CreatePostInput,
  type Post,
  type PostFormValues,
  type PostType,
  type UpdatePostInput,
} from '../../api/posts';
import {
  COMPLIANCE_BUTTON_COPY,
  COMPLIANCE_CHECKING_COPY,
  aiComplianceApi,
  complianceButtonState,
  type ComplianceOutcome,
} from '../../api/ai-compliance';
import { useIntegrationQuery } from '../../hooks/use-integration-query';
import { useGhostSuggestion } from '../../hooks/use-ghost-suggestion';
import { CompliancePanel } from './CompliancePanel';
import { GhostSuggestionPreview } from './GhostSuggestionPreview';
import { Button } from '../ui/form/button';
import { Input } from '../ui/form/input';
import { Select } from '../ui/form/select';
import { Textarea } from '../ui/form/textarea';

type PostFormProps =
  | {
      mode: 'create';
      submitLabel: string;
      onSubmit: (payload: CreatePostInput) => Promise<void>;
      onCancel?: () => void;
    }
  | {
      mode: 'edit';
      initial: Post;
      submitLabel: string;
      onSubmit: (payload: UpdatePostInput) => Promise<void>;
      onCancel?: () => void;
    };

export function PostForm(props: PostFormProps) {
  const { mode, submitLabel, onSubmit, onCancel } = props;
  const channels = useIntegrationQuery();
  const form = useForm<PostFormValues>({
    defaultValues: {
      title: props.mode === 'edit' ? (props.initial.title ?? '') : '',
      content: props.mode === 'edit' ? props.initial.content : '',
      type: props.mode === 'edit' && props.initial.state === 'DRAFT' ? 'draft' : 'schedule',
      publishDate: props.mode === 'edit' ? fromIsoToDateTimeLocal(props.initial.publishDate) : '',
      integrationId: props.mode === 'edit' ? (props.initial.channelId ?? '') : '',
    },
  });
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const type = form.watch('type');
  const selectedIntegrationId = form.watch('integrationId');
  // Ghost suggestion hanya di rumah buat-post utama (mode create), bukan di edit.
  const content = form.watch('content') ?? form.getValues('content') ?? '';
  const ghost = useGhostSuggestion(content, mode === 'create');
  const composerRef = useRef<HTMLDivElement | null>(null);

  const handleAcceptSuggestion = () => {
    const textarea = composerRef.current?.querySelector('textarea');
    const current = form.getValues('content') ?? '';
    const caret = textarea?.selectionStart ?? current.length;
    const next = ghost.accept(current, caret);
    if (next === null) return;
    form.setValue('content', next, { shouldDirty: true });
    const pos = caret + (next.length - current.length);
    if (textarea) {
      textarea.focus();
      try {
        textarea.setSelectionRange(pos, pos);
      } catch {
        // textarea tanpa dukungan selectionRange tetap menyimpan nilai yang benar.
      }
    }
  };

  const handleContentKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      ghost.clear();
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && ghost.suggestion) {
      event.preventDefault();
      handleAcceptSuggestion();
    }
  };
  const availableTypes: readonly PostType[] =
    mode === 'edit' ? ['draft', 'schedule'] : POST_TYPES;

  const currentChannelLabel =
    mode === 'edit'
      ? (channels.channels.find((c) => c.id === props.initial.channelId)?.label ?? 'Channel saat ini')
      : null;

  const [complianceChecking, setComplianceChecking] = useState(false);
  const [compliance, setCompliance] = useState<ComplianceOutcome | null>(null);
  const contentVersion = useRef(0);

  // Hasil basi tidak pernah dibiarkan tampak untuk teks yang sudah berubah.
  useEffect(() => {
    contentVersion.current += 1;
    setCompliance(null);
  }, [content]);

  const { disabled: complianceDisabled, reason: complianceDisabledReason } =
    complianceButtonState(content, complianceChecking);

  const handleComplianceCheck = () => {
    if (complianceDisabled) return;
    const snapshot = form.getValues('content') ?? '';
    const version = contentVersion.current;
    setComplianceChecking(true);
    setCompliance(null);
    void (async () => {
      try {
        // Satu klik = satu POST {content} persis; server yang men-trim.
        const outcome = await aiComplianceApi.check(snapshot);
        if (version === contentVersion.current) setCompliance(outcome);
      } finally {
        if (version === contentVersion.current) setComplianceChecking(false);
      }
    })();
  };

  const handleSubmit: SubmitHandler<PostFormValues> = async (values) => {
    setGeneralError(null);
    form.clearErrors(['title', 'content', 'publishDate', 'integrationId']);
    const result = validatePostForm(values, mode);
    if (result.errors.content) form.setError('content', { message: result.errors.content });
    if (result.errors.title) form.setError('title', { message: result.errors.title });
    if (result.errors.publishDate) form.setError('publishDate', { message: result.errors.publishDate });
    if (result.errors.integrationId) {
      form.setError('integrationId', { message: result.errors.integrationId });
    }

    if (mode === 'create') {
      if (!result.createPayload) return;
      setSubmitting(true);
      try {
        await onSubmit(result.createPayload);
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
      return;
    }

    if (!result.updatePayload) return;
    setSubmitting(true);
    try {
      await (onSubmit as (payload: UpdatePostInput) => Promise<void>)(result.updatePayload);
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

  const submitDisabled =
    submitting ||
    (mode === 'create' &&
      (channels.status !== 'ready' || !selectedIntegrationId.trim()));

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={form.handleSubmit(handleSubmit)} className="flex flex-col gap-4">
        {mode === 'create' ? (
          <div className="flex flex-col gap-2">
            <Select
              name="integrationId"
              label="Channel"
              ref={form.register('integrationId').ref}
              disabled={submitting || channels.status !== 'ready'}
            >
              <option value="">
                {channels.status === 'loading' ? 'Memuat channel…' : 'Pilih channel'}
              </option>
              {channels.channels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.label}
                </option>
              ))}
            </Select>
            {channels.status === 'error' && (
              <div
                role="alert"
                className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-3 text-sm leading-6 text-danger"
              >
                <p>
                  {channels.error?.message ||
                    'Daftar channel belum dapat dimuat. Periksa koneksi lalu coba lagi.'}
                </p>
                <Button type="button" secondary onClick={channels.retry}>
                  Coba lagi
                </Button>
              </div>
            )}
            {channels.status === 'empty' && (
              <div className="rounded-lg border border-line bg-nav p-3 text-sm leading-6 text-ink-muted">
                <p>Belum ada channel yang terhubung di organisasi ini.</p>
                <Button type="button" secondary onClick={channels.retry} className="mt-2">
                  Periksa lagi
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <span className="text-[14px] font-medium text-ink">Channel</span>
            {channels.status === 'error' ? (
              <div
                role="alert"
                className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-3 text-sm leading-6 text-danger"
              >
                <p>Daftar channel belum dapat dimuat.</p>
                <Button type="button" secondary onClick={channels.retry}>
                  Coba lagi
                </Button>
              </div>
            ) : (
              <p className="rounded-lg border border-line bg-panel px-4 py-2 text-sm font-semibold text-ink">
                {currentChannelLabel}
              </p>
            )}
            <p className="text-xs text-ink-muted">
              Channel tidak dapat diubah setelah postingan dibuat.
            </p>
          </div>
        )}

        <Input
          name="title"
          label="Judul (opsional)"
          type="text"
          placeholder="Judul singkat untuk memudahkan pencarian"
        />
        <div
          ref={composerRef}
          className="flex flex-col gap-2"
          onBlurCapture={(event) => {
            const next = event.relatedTarget as Node | null;
            if (next && event.currentTarget.contains(next)) return;
            ghost.clear();
          }}
        >
          <Textarea
            name="content"
            label="Konten postingan"
            placeholder="Tulis konten yang ingin Anda terbitkan…"
            onKeyDown={mode === 'create' ? handleContentKeyDown : undefined}
          />
          {mode === 'create' && (
            <GhostSuggestionPreview
              suggestion={ghost.suggestion}
              onAccept={handleAcceptSuggestion}
            />
          )}
        </div>
        {mode === 'create' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                secondary
                disabled={complianceDisabled}
                title={complianceDisabledReason}
                aria-describedby={complianceDisabledReason ? 'compliance-disabled-reason' : undefined}
                onClick={handleComplianceCheck}
              >
                {complianceChecking ? COMPLIANCE_CHECKING_COPY : COMPLIANCE_BUTTON_COPY}
              </Button>
              {complianceDisabledReason && (
                <p id="compliance-disabled-reason" className="text-xs text-ink-muted">
                  {complianceDisabledReason}
                </p>
              )}
            </div>
            <CompliancePanel state={compliance} onClose={() => setCompliance(null)} />
          </div>
        )}
        <Select name="type" label="Cara penyimpanan" ref={form.register('type').ref}>
          {availableTypes.map((value) => (
            <option key={value} value={value}>
              {POST_TYPE_LABELS[value]}
            </option>
          ))}
        </Select>
        <Input
          name="publishDate"
          label={
            type === 'schedule'
              ? 'Tanggal dan jam terbit'
              : 'Tanggal dan jam terbit (opsional)'
          }
          type="datetime-local"
          disabled={type === 'now' || submitting}
        />
        {type === 'now' && (
          <p className="text-xs text-ink-muted">
            Postingan akan diterbitkan sekarang; waktu terbit ditentukan oleh layanan.
          </p>
        )}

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
          <Button type="submit" loading={submitting} disabled={submitDisabled}>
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
