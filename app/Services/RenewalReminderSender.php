<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class RenewalReminderSender
{
    public function sendDue(): array
    {
        $today = now('Asia/Tehran')->toDateString();
        $ids = DB::table('divan_admin_renewals')->where('expires_on', '>=', $today)->pluck('id');
        $sent = 0;
        $failed = 0;
        foreach ($ids as $id) {
            try {
                $didSend = DB::transaction(function () use ($id, $today) {
                    $item = DB::table('divan_admin_renewals')->where('id', $id)->lockForUpdate()->first();
                    if (! $item || $item->expires_on < $today || $item->last_notified_for === $item->expires_on) {
                        return false;
                    }
                    $days = now('Asia/Tehran')->startOfDay()->diffInDays(\Carbon\CarbonImmutable::parse($item->expires_on, 'Asia/Tehran'), false);
                    if ($days > $item->notify_days) {
                        return false;
                    }
                    $this->sendSms($item->admin_mobile, "یادآوری دیوان انصار: اعتبار {$item->title} در تاریخ {$item->expires_on} به پایان می‌رسد. لطفاً برای تمدید اقدام کنید.");
                    DB::table('divan_admin_renewals')->where('id', $id)->update(['last_notified_for' => $item->expires_on]);

                    return true;
                });
                if ($didSend) {
                    $sent++;
                }
            } catch (\Throwable $e) {
                $failed++;
                Log::warning('Renewal reminder could not be sent', ['reminder_id' => $id, 'exception' => $e::class]);
            }
        }

        return ['sent' => $sent, 'failed' => $failed];
    }

    private function sendSms(string $mobile, string $message): void
    {
        $username = config('services.sms3300.username');
        $password = config('services.sms3300.password');
        $line = config('services.sms3300.line');
        if (blank($username) || blank($password) || blank($line)) {
            throw new \RuntimeException('SMS3300 is not configured');
        }
        try {
            $response = Http::asJson()->acceptJson()->withoutRedirecting()->timeout(15)
                ->post('https://sms.3300.ir/api/wsSend.ashx', [
                    'username' => $username,
                    'password' => $password,
                    'mobile' => $mobile,
                    'message' => $message,
                    'line' => $line,
                ]);
        } catch (ConnectionException $e) {
            throw new \RuntimeException('SMS3300 connection failed', previous: $e);
        }
        $id = $response->json('data.message_id');
        if (! $response->successful() || ! in_array($response->json('status'), [-1, '-1'], true)
            || ! is_scalar($id) || ! ctype_digit((string) $id) || (int) $id < 1000) {
            throw new \RuntimeException('SMS3300 rejected renewal reminder');
        }
    }
}
