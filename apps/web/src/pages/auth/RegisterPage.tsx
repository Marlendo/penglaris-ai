import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { ApiError, isAuthField } from '../../api/client';
import { authApi, extractUser } from '../../api/auth';
import { useMe } from '../../auth/AuthProvider';
import { Button } from '../../components/ui/form/button';
import { Input } from '../../components/ui/form/input';
import { AuthLayout } from './AuthLayout';

interface RegisterInputs {
  email: string;
  password: string;
  name: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function RegisterPage() {
  const form = useForm<RegisterInputs>({
    defaultValues: { email: '', password: '', name: '' },
  });
  const navigate = useNavigate();
  const { markAuthenticated } = useMe();
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const onSubmit: SubmitHandler<RegisterInputs> = async (values) => {
    setGeneralError(null);
    const email = values.email.trim();
    const name = values.name.trim();
    if (!email || !EMAIL_PATTERN.test(email)) {
      form.setError('email', { message: 'Masukkan alamat email yang valid.' });
      return;
    }
    if (values.password.length < 8) {
      form.setError('password', {
        message: 'Kata sandi minimal 8 karakter.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const session = await authApi.register({
        email,
        password: values.password,
        ...(name ? { name } : {}),
      });
      markAuthenticated(extractUser(session));
      navigate('/', { replace: true });
    } catch (err) {
      const apiError =
        err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      if (isAuthField(apiError.field)) {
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
      title="Daftar"
      description="Buat akun Penglaris AI untuk mulai menyusun kalender dan menjadwalkan konten."
      footer={
        <span>
          Sudah punya akun?{' '}
          <Link to="/auth/login" className="font-semibold text-brand-ink underline">
            Masuk
          </Link>
        </span>
      }
    >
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
            autoComplete="new-password"
            placeholder="Minimal 8 karakter"
          />
          <Input
            name="name"
            label="Nama"
            type="text"
            autoComplete="name"
            placeholder="Nama Anda (opsional)"
          />

          <p className="text-xs leading-5 text-ink-muted">
            Dengan mendaftar, Anda menyetujui ketentuan layanan dan kebijakan
            privasi Penglaris AI.
          </p>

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
            Buat akun
          </Button>
          {submitting && (
            <p role="status" aria-live="polite" className="text-center text-sm text-ink-muted">
              Sedang membuat akun…
            </p>
          )}
        </form>
      </FormProvider>
    </AuthLayout>
  );
}
