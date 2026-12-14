<?php

namespace App\Services;

use App\Exceptions\ApiError;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class Sms3300OtpSender
{
    public function send(string $mobile, string $code): void
    {
        $this->sendText($mobile, "<#> کد ورود دیوان انصار: {$code}\nOABq9xfFQIB");
    }

    public function sendText(string $mobile, string $message): void
    {
        $username = config('services.sms3300.username');
        $password = config('services.sms3300.password');
        $line = config('services.sms3300.line');
        if (blank($username) || blank($password) || blank($line)) {
            throw new ApiError(503, 'otp_provider_unavailable', 'ارسال پیامک فعلاً آماده نیست.');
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
            throw new ApiError(502, 'otp_provider_error', 'ارتباط با سامانهٔ پیامک برقرار نشد.');
        }

        $id = $response->json('data.message_id');
        if (! $response->successful() || ! in_array($response->json('status'), [-1, '-1'], true)
            || ! is_scalar($id) || ! ctype_digit((string) $id) || (int) $id < 1000) {
            Log::warning('SMS3300 message rejected', ['http_status' => $response->status()]);
            throw new ApiError(502, 'otp_provider_error', 'ارسال پیامک انجام نشد. لطفاً بعداً دوباره تلاش کنید.');
        }
    }
}
