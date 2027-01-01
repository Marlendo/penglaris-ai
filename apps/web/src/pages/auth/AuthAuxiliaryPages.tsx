import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { LinkButton } from '../../components/ui/button';
import { Button } from '../../components/ui/form/button';
import { Input } from '../../components/ui/form/input';
import { AuthLayout } from './AuthLayout';

const PENDING_SERVICE_MESSAGE =
  'Layanan ini belum tersedia di backend saat ini. Coba lagi nanti atau kembali ke halaman masuk.';

/** Copy diport dari halaman lama; endpoint pemulihan belum ada di kontrak Phase 4a. */
export function ForgotPage() {
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  const [notice, setNotice] = useState<string | null>(null);
  const onSubmit: SubmitHandler<{ email: string }> = (values) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      form.setError('email', { message: 'Masukkan alamat email yang valid.' });
      return;
    }
    setNotice(PENDING_SERVICE_MESSAGE);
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
            <div role="status" className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink">
              {notice}
              <div className="mt-2">
                <Link to="/auth/login" className="font-semibold text-brand-ink underline">
                  Kembali ke masuk
                </Link>
              </div>
            </div>
          )}
          <Button type="submit" className="mt-2 w-full">
            Kirim email pengaturan ulang kata sandi
          </Button>
        </form>
      </FormProvider>
    </AuthLayout>
  );
}

export function ForgotReturnPage() {
  const { token } = useParams<{ token: string }>();
  const form = useForm<{ password: string; repeatPassword: string }>({
    defaultValues: { password: '', repeatPassword: '' },
  });
  const [notice, setNotice] = useState<string | null>(null);

  const onSubmit: SubmitHandler<{ password: string; repeatPassword: string }> = (values) => {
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
    void token;
    setNotice(PENDING_SERVICE_MESSAGE);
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
          {notice && (
            <div role="status" className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink">
              {notice}
            </div>
          )}
          <Button type="submit" className="mt-2 w-full">
            Ubah kata sandi
          </Button>
        </form>
      </FormProvider>
    </AuthLayout>
  );
}

export function ActivatePage() {
  const form = useForm<{ email: string }>({ defaultValues: { email: '' } });
  const [notice, setNotice] = useState<string | null>(null);

  const onSubmit: SubmitHandler<{ email: string }> = (values) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      form.setError('email', { message: 'Masukkan alamat email yang valid.' });
      return;
    }
    setNotice(PENDING_SERVICE_MESSAGE);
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
            {notice && (
              <div role="status" className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink">
                {notice}
              </div>
            )}
            <Button type="submit">Kirim ulang email aktivasi</Button>
          </form>
        </FormProvider>
      </div>
    </AuthLayout>
  );
}

export function ActivateCodePage() {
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
      <div role="status" className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink">
        <p>{PENDING_SERVICE_MESSAGE}</p>
        <div className="mt-2">
          <Link to="/auth/login" className="font-semibold text-brand-ink underline">
            Buka halaman masuk
          </Link>
        </div>
      </div>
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
