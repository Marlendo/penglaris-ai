import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError, isAuthField } from '../../api/client';
import { authApi, extractUser } from '../../api/auth';
import { useMe } from '../../auth/AuthProvider';
import { Button } from '../../components/ui/form/button';
import { Input } from '../../components/ui/form/input';
import { AuthLayout } from './AuthLayout';

interface LoginInputs {
  email: string;
  password: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginPage() {
  const form = useForm<LoginInputs>({
    defaultValues: { email: '', password: '' },
  });
  const navigate = useNavigate();
  const location = useLocation();
  const routeNotice = (location.state as { notice?: string } | null)?.notice ?? null;
  const { markAuthenticated } = useMe();
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [notActivated, setNotActivated] = useState(false);

  const onSubmit: SubmitHandler<LoginInputs> = async (values) => {
    setGeneralError(null);
    setNotActivated(false);
    const email = values.email.trim();
    if (!email || !EMAIL_PATTERN.test(email)) {
      form.setError('email', { message: 'Masukkan alamat email yang valid.' });
      return;
    }
    if (!values.password) {
      form.setError('password', { message: 'Masukkan kata sandi Anda.' });
      return;
    }

    setSubmitting(true);
    try {
      const session = await authApi.login({ email, password: values.password });
      markAuthenticated(extractUser(session));
      navigate('/', { replace: true });
    } catch (err) {
      const apiError =
        err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      if (apiError.kind === 'not-activated') {
        setNotActivated(true);
      } else if (isAuthField(apiError.field) && apiError.field !== 'name') {
        form.setError(apiError.field, { message: apiError.message });
      } else {
        setGeneralError(apiError.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Masuk"
      description="Masuk ke ruang kerja Penglaris AI untuk mengatur kalender, jadwal, dan channel Anda."
      footer={
        <span>
          Belum punya akun?{' '}
          <Link to="/auth" className="font-semibold text-brand-ink underline">
            Daftar
          </Link>
        </span>
      }
    >
      {routeNotice && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink"
        >
          {routeNotice}
        </div>
      )}
      <FormProvider {...form}>
        <form
          noValidate
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          <Input
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="Alamat email"
          />
          <Input
            name="password"
            label="Kata sandi"
            type="password"
            autoComplete="current-password"
            placeholder="Kata sandi"
          />

          {notActivated && (
            <div
              role="status"
              className="rounded-lg border border-line bg-brand-tint p-4 text-sm leading-6 text-brand-ink"
            >
              <p>Akun Anda belum diaktifkan. Periksa email untuk tautan aktivasi.</p>
              <Link
                to="/auth/activate"
                className="mt-1 inline-block font-semibold underline"
              >
                Kirim ulang email aktivasi
              </Link>
            </div>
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
                onClick={form.handleSubmit(onSubmit)}
              >
                Coba lagi
              </Button>
            </div>
          )}

          <Button
            type="submit"
            loading={submitting}
            disabled={submitting}
            className="mt-2 w-full"
          >
            Masuk
          </Button>
          {submitting && (
            <p role="status" aria-live="polite" className="text-center text-sm text-ink-muted">
              Sedang memproses masuk…
            </p>
          )}

          <div className="mt-1 text-center text-sm">
            <Link to="/auth/forgot" className="text-brand-ink underline">
              Lupa kata sandi?
            </Link>
          </div>
        </form>
      </FormProvider>
    </AuthLayout>
  );
}
