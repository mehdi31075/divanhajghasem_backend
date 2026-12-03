<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\User;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

class AdminTools
{
    public function handle(string $action, array $input, User $admin): array
    {
        $owner = strtolower($admin->Username);

        if ($action === 'vault_list') {
            return ['ok' => true, 'items' => DB::table('divan_admin_secrets')
                ->where('owner_username', $owner)
                ->orderBy('title')
                ->get(['id', 'title', 'login_name', 'website', 'notes', 'updated_at'])];
        }
        if ($action === 'vault_reveal') {
            $limitKey = 'vault-reveal:'.hash('sha256', $owner);
            if (RateLimiter::tooManyAttempts($limitKey, 5)) {
                throw new ApiError(429, 'too_many_attempts', 'تلاش‌های ناموفق زیاد بود. چند دقیقه بعد دوباره امتحان کنید.');
            }
            $password = $input['admin_password'] ?? null;
            if (! is_string($password) || $password === '' || mb_strlen($password) > 4096) {
                throw new ApiError(422, 'password_required', 'رمز ورود مدیر را وارد کنید.');
            }
            if (! $this->passwordMatches($admin, $password)) {
                RateLimiter::hit($limitKey, 300);
                throw new ApiError(403, 'wrong_password', 'رمز ورود مدیر درست نیست.');
            }
            RateLimiter::clear($limitKey);
            $row = $this->ownedRow('divan_admin_secrets', $owner, $input);

            return ['ok' => true, 'password' => Crypt::decryptString($row->encrypted_password)];
        }
        if ($action === 'vault_save') {
            $id = $this->optionalId($input);
            if ($id) {
                $this->ownedRow('divan_admin_secrets', $owner, $input);
            }
            $title = $this->requiredString($input, 'title', 120);
            $secret = $input['password'] ?? '';
            if (! is_string($secret) || mb_strlen($secret) > 4096) {
                throw new ApiError(422, 'invalid_password', 'رمز سرویس معتبر نیست.');
            }
            if (! $id && $secret === '') {
                throw new ApiError(422, 'password_required', 'رمز سرویس را وارد کنید.');
            }
            $data = [
                'title' => $title,
                'login_name' => $this->optionalString($input, 'login_name', 255),
                'website' => $this->optionalString($input, 'website', 500),
                'notes' => $this->optionalString($input, 'notes', 2000),
                'updated_at' => now(),
            ];
            if ($secret !== '') {
                $data['encrypted_password'] = Crypt::encryptString($secret);
            }
            if ($id) {
                DB::table('divan_admin_secrets')->where('id', $id)->where('owner_username', $owner)->update($data);
            } else {
                $data['owner_username'] = $owner;
                $data['created_at'] = now();
                $id = DB::table('divan_admin_secrets')->insertGetId($data);
            }

            return ['ok' => true, 'id' => $id];
        }
        if ($action === 'vault_delete') {
            $row = $this->ownedRow('divan_admin_secrets', $owner, $input);
            DB::table('divan_admin_secrets')->where('id', $row->id)->where('owner_username', $owner)->delete();

            return ['ok' => true];
        }
        if ($action === 'renewal_list') {
            $today = now('Asia/Tehran')->startOfDay();
            $items = DB::table('divan_admin_renewals')->where('owner_username', $owner)
                ->orderBy('expires_on')->get(['id', 'title', 'expires_on', 'notify_days', 'admin_mobile', 'last_notified_for']);
            foreach ($items as $item) {
                $item->days_remaining = $today->diffInDays(\Carbon\CarbonImmutable::parse($item->expires_on, 'Asia/Tehran'), false);
            }

            return ['ok' => true, 'items' => $items];
        }
        if ($action === 'renewal_save') {
            $id = $this->optionalId($input);
            if ($id) {
                $this->ownedRow('divan_admin_renewals', $owner, $input);
            }
            $expiry = $this->requiredString($input, 'expires_on', 10);
            if (! preg_match('/\A(\d{4})-(\d{2})-(\d{2})\z/', $expiry, $parts)
                || ! checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1])) {
                throw new ApiError(422, 'invalid_date', 'تاریخ انقضا را به میلادی وارد کنید.');
            }
            $days = filter_var($input['notify_days'] ?? null, FILTER_VALIDATE_INT);
            if ($days === false || $days < 1 || $days > 90) {
                throw new ApiError(422, 'invalid_days', 'تعداد روزهای یادآوری باید بین ۱ تا ۹۰ باشد.');
            }
            $mobile = $this->requiredString($input, 'admin_mobile', 15);
            if (! preg_match('/\A09\d{9}\z/', $mobile)) {
                throw new ApiError(422, 'invalid_mobile', 'شماره موبایل مدیر را به شکل 09xxxxxxxxx وارد کنید.');
            }
            $data = [
                'title' => $this->requiredString($input, 'title', 120),
                'expires_on' => $expiry,
                'notify_days' => $days,
                'admin_mobile' => $mobile,
                'updated_at' => now(),
            ];
            if ($id) {
                DB::table('divan_admin_renewals')->where('id', $id)->where('owner_username', $owner)->update($data);
            } else {
                $data['owner_username'] = $owner;
                $data['created_at'] = now();
                $id = DB::table('divan_admin_renewals')->insertGetId($data);
            }

            return ['ok' => true, 'id' => $id];
        }
        if ($action === 'renewal_delete') {
            $row = $this->ownedRow('divan_admin_renewals', $owner, $input);
            DB::table('divan_admin_renewals')->where('id', $row->id)->where('owner_username', $owner)->delete();

            return ['ok' => true];
        }

        throw new ApiError(404, 'unknown_action', 'درخواست شناخته نشد.');
    }

    private function ownedRow(string $table, string $owner, array $input): object
    {
        $id = $this->optionalId($input);
        $row = $id ? DB::table($table)->where('id', $id)->where('owner_username', $owner)->first() : null;
        if (! $row) {
            throw new ApiError(404, 'not_found', 'مورد پیدا نشد.');
        }

        return $row;
    }

    private function optionalId(array $input): ?int
    {
        $value = $input['id'] ?? null;
        if ($value === null || $value === '') {
            return null;
        }
        if (! is_scalar($value) || ! ctype_digit((string) $value) || (int) $value < 1) {
            throw new ApiError(422, 'invalid_id', 'شناسه معتبر نیست.');
        }

        return (int) $value;
    }

    private function requiredString(array $input, string $key, int $max): string
    {
        $value = $this->optionalString($input, $key, $max);
        if ($value === '') {
            throw new ApiError(422, 'required_field', 'فیلدهای ضروری را کامل کنید.');
        }

        return $value;
    }

    private function optionalString(array $input, string $key, int $max): string
    {
        $value = $input[$key] ?? '';
        if (! is_string($value) || mb_strlen($value) > $max) {
            throw new ApiError(422, 'invalid_field', 'مقدار یکی از فیلدها معتبر نیست.');
        }

        return trim($value);
    }

    private function passwordMatches(User $admin, string $password): bool
    {
        $hash = $admin->Password;

        return preg_match('/\A[a-f0-9]{64}\z/', $hash)
            ? hash_equals($hash, hash('sha256', strtolower($admin->Username).$password))
            : password_verify($password, $hash);
    }
}
