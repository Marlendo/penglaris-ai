import { useEffect, useRef, useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import {
  authRecoveryApi,
  FORGOT_GENERIC_NOTICE,
  mapRecoveryError,
  RESEND_ACTIVATION_GENERIC_NOTICE,
  validateEmailField,
} from '../../api/auth-recovery';
import { LinkButton } from '../../components/ui/button';
import { Button } from '../../components/ui/form/button';
import { Input } from '../../components/ui/form/input';
import { AuthLayout } from './AuthLayout';

function ErrorNotice({
  message,
  onRetry,
  retryLabel = 'Coba lagi',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && (
        <Button type="button" secondary onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

function SuccessNotice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink"
    >
      {children}
    </div>
  );
}

/** Copy lama + POST /auth/forgot (selalu 200 generik anti-enumerasi). */
export function ForgotPage() {
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit: SubmitHandler<{ email: string }> = async (values) => {
    setError(null);
    setNotice(null);
    const emailError = validateEmailField(values.email);
    if (emailError) {
      form.setError('email', { message: emailError });
      return;
    }
    setSubmitting(true);
    try {
      await authRecoveryApi.forgot(values.email);
      form.reset({ email: '' });
      setNotice(FORGOT_GENERIC_NOTICE);
    } catch (err) {
      setError(mapRecoveryError(err, 'email').message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Lupa kata sandi"
      description="Masukkan email Anda untuk menerima tautan pengaturan ulang kata sandi."
      footer={
        <Link to="/auth/login" className="text-brand-ink underline">
          Kembali ke masuk
        </Link>
      }
    >
      <FormProvider {...form}>
        <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <Input
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="Alamat email"
          />
          {notice && (
            <SuccessNotice>
              <p>{notice}</p>
              <div className="mt-2">
                <Link to="/auth/login" className="font-semibold text-brand-ink underline">
                  Kembali ke masuk
                </Link>
              </div>
            </SuccessNotice>
          )}
          {error && (
            <ErrorNotice message={error} onRetry={form.handleSubmit(onSubmit)} />
          )}
          <Button type="submit" loading={submitting} disabled={submitting} className="mt-2 w-full">
            Kirim email pengaturan ulang kata sandi
          </Button>
          {submitting && (
            <p role="status" className="text-sm text-ink-muted">
              Sedang memproses permintaan…
            </p>
          )}
        </form>
      </FormProvider>
    </AuthLayout>
  );
}

/** POST /auth/reset-password dengan token dari URL; sukses → login + pesan. */
export function ForgotReturnPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const form = useForm<{ password: string; repeatPassword: string }>({
    defaultValues: { password: '', repeatPassword: '' },
  });
  const [submitting, setSubmitting] = useState(false);
  const [invalidToken, setInvalidToken] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit: SubmitHandler<{ password: string; repeatPassword: string }> = async (values) => {
    setError(null);
    form.clearErrors(['password', 'repeatPassword']);
    if (!token || token.length < 5) {
      setInvalidToken(true);
      return;
    }
    if (values.password.length < 8) {
      form.setError('password', { message: 'Kata sandi minimal 8 karakter.' });
      return;
    }
    if (values.password !== values.repeatPassword) {
      form.setError('repeatPassword', {
        message: 'Ulangi kata sandi harus sama dengan kata sandi baru.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await authRecoveryApi.resetPassword({
        token,
        password: values.password,
        repeatPassword: values.repeatPassword,
      });
      navigate('/auth/login', {
        replace: true,
        state: { notice: 'Kata sandi berhasil diubah. Silakan masuk dengan kata sandi baru.' },
      });
    } catch (err) {
      const mapped = mapRecoveryError(err, 'token');
      if (mapped.code === 'AUTH_TOKEN_INVALID') setInvalidToken(true);
      else setError(mapped.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Atur ulang kata sandi"
      description="Buat kata sandi baru untuk akun Anda."
      footer={
        <Link to="/auth/login" className="text-brand-ink underline">
          Kembali ke masuk
        </Link>
      }
    >
      {invalidToken ? (
        <div className="space-y-4">
          <ErrorNotice message={mapRecoveryError(new ApiError('AUTH_TOKEN_INVALID', 400), 'token').message} />
          <LinkButton to="/auth/forgot" className="w-full">
            Minta tautan baru
          </LinkButton>
        </div>
      ) : (
        <FormProvider {...form}>
          <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              name="password"
              label="Kata sandi baru"
              type="password"
              autoComplete="new-password"
              placeholder="Minimal 8 karakter"
            />
            <Input
              name="repeatPassword"
              label="Ulangi kata sandi"
              type="password"
              autoComplete="new-password"
              placeholder="Ulangi kata sandi baru"
            />
            {error && <ErrorNotice message={error} onRetry={form.handleSubmit(onSubmit)} />}
            <Button type="submit" loading={submitting} disabled={submitting} className="mt-2 w-full">
              Ubah kata sandi
            </Button>
            {submitting && (
              <p role="status" className="text-sm text-ink-muted">
                Sedang menyimpan kata sandi baru…
              </p>
            )}
          </form>
        </FormProvider>
      )}
    </AuthLayout>
  );
}

/** POST /auth/resend-activation (200 generik anti-enumerasi). */
export function ActivatePage() {
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit: SubmitHandler<{ email: string }> = async (values) => {
    setError(null);
    setNotice(null);
    const emailError = validateEmailField(values.email);
    if (emailError) {
      form.setError('email', { message: emailError });
      return;
    }
    setSubmitting(true);
    try {
      await authRecoveryApi.resendActivation(values.email);
      form.reset({ email: '' });
      setNotice(RESEND_ACTIVATION_GENERIC_NOTICE);
    } catch (err) {
      setError(mapRecoveryError(err, 'email').message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Aktivasi akun Anda"
      description="Terima kasih sudah mendaftar! Periksa email Anda untuk mengaktifkan akun."
      footer={
        <span>
          Sudah aktif?{' '}
          <Link to="/auth/login" className="font-semibold text-brand-ink underline">
            Masuk
          </Link>
        </span>
      }
    >
      <div className="space-y-6">
        <div>
          <h2 className="text-base font-bold text-ink">Belum menerima email?</h2>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Anda dapat meminta pengiriman ulang tautan aktivasi.
          </p>
        </div>
        <FormProvider {...form}>
          <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              name="email"
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="Alamat email"
            />
            {notice && <SuccessNotice>{notice}</SuccessNotice>}
            {error && <ErrorNotice message={error} onRetry={form.handleSubmit(onSubmit)} />}
            <Button type="submit" loading={submitting} disabled={submitting}>
              Kirim ulang email aktivasi
            </Button>
          </form>
        </FormProvider>
      </div>
    </AuthLayout>
  );
}

/** POST /auth/activate sekali saat masuk; BE tidak auto-cookie → arahkan ke login. */
export function ActivateCodePage() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const started = useRef(false);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!code || code.length < 5) {
      setError(mapRecoveryError(new ApiError('AUTH_TOKEN_INVALID', 400), 'token').message);
      setStatus('error');
      return;
    }
    let active = true;
    authRecoveryApi
      .activate(code)
      .then(() => {
        if (!active) return;
        setStatus('success');
        navigate('/auth/login', {
          replace: true,
          state: { notice: 'Akun berhasil diaktifkan. Silakan masuk sekarang.' },
        });
      })
      .catch((err) => {
        if (!active) return;
        setError(mapRecoveryError(err, 'token').message);
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [code, navigate]);

  return (
    <AuthLayout
      title="Aktivasi akun"
      description="Tautan aktivasi sedang diproses."
      footer={
        <Link to="/auth/login" className="text-brand-ink underline">
          Kembali ke masuk
        </Link>
      }
    >
      {status === 'loading' && (
        <p role="status" className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink">
          Sedang mengaktifkan akun…
        </p>
      )}
      {status === 'success' && (
        <SuccessNotice>
          Akun berhasil diaktifkan.{' '}
          <Link to="/auth/login" className="font-semibold text-brand-ink underline">
            Buka halaman masuk
          </Link>
        </SuccessNotice>
      )}
      {status === 'error' && (
        <div className="space-y-4">
          <ErrorNotice message={error || 'Tautan aktivasi tidak dapat diproses.'} />
          <LinkButton to="/auth/activate" className="w-full">
            Minta tautan aktivasi baru
          </LinkButton>
        </div>
      )}
    </AuthLayout>
  );
}

export function LoginRequiredPage() {
  return (
    <AuthLayout
      title="Masuk diperlukan"
      description="Masuk untuk menggunakan panduan pembuatan kode API di Penglaris AI."
      footer={
        <Link to="/" className="text-brand-ink underline">
          Kembali ke beranda
        </Link>
      }
    >
      <LinkButton to="/auth/login" className="w-full">
        Buka halaman masuk
      </LinkButton>
    </AuthLayout>
  );
}
