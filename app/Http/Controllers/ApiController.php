<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiError;
use App\Services\DivanApi;
use App\Services\AdminTools;
use Illuminate\Http\Request;

class ApiController extends Controller
{
    public function __invoke(Request $request, DivanApi $api)
    {
        $action = $request->query('action', '');
        if (! is_string($action)) {
            throw new ApiError(422, 'invalid_action', 'درخواست معتبر نیست.');
        }

        if ($request->method() === 'POST' && empty($_POST) && empty($_FILES) && (int) $request->server('CONTENT_LENGTH') > 0) {
            $postMax = ini_get('post_max_size') ?: 'نامشخص';
            throw new ApiError(413, 'payload_too_large', "حجم فایل ارسالی بیشتر از محدودیت سرور (post_max_size: {$postMax}) است. لطفاً محدودیت post_max_size و upload_max_filesize در php.ini یا تنظیمات هاست را افزایش دهید یا فایل را مستقیماً در مسیر storage/app/apk قرار دهید.");
        }

        if ($action === 'category_image' && $request->isMethod('GET')) {
            $filename = $request->query('file');
            if (! is_string($filename) || ! preg_match('/\A[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(?:png|jpe?g|gif|webp)\z/i', $filename)) {
                throw new ApiError(404, 'image_not_found', 'تصویر دسته پیدا نشد.');
            }

            $directory = realpath(public_path('upload/category'));
            $path = $directory ? realpath($directory . DIRECTORY_SEPARATOR . $filename) : false;
            if (! $directory || ! $path || ! str_starts_with($path, $directory . DIRECTORY_SEPARATOR) || ! is_file($path)) {
                throw new ApiError(404, 'image_not_found', 'تصویر دسته پیدا نشد.');
            }
            $mime = mime_content_type($path);
            if (! in_array($mime, ['image/png', 'image/jpeg', 'image/gif', 'image/webp'], true)) {
                throw new ApiError(404, 'image_not_found', 'تصویر دسته پیدا نشد.');
            }

            return response()->file($path, [
                'Content-Type' => $mime,
                'Cache-Control' => 'public, max-age=604800',
                'X-Content-Type-Options' => 'nosniff',
            ]);
        }
        if ($action === 'app_download' && $request->isMethod('GET')) {
            $id = $request->query('id');
            $version = $request->query('v');
            $download = $api->appDownload(is_string($id) && ctype_digit($id) ? (int) $id : null, is_string($version) ? $version : null);
            if (! $download) {
                return response('فایل اپلیکیشن هنوز روی سرور قرار نگرفته است. لطفاً فایل APK را در بخش نسخه‌های اپلیکیشن بارگذاری یا شناسایی کنید.', 404, [
                    'Content-Type' => 'text/plain; charset=utf-8',
                ]);
            }

            return response()->download($download['path'], $download['filename'], [
                'Content-Type' => 'application/vnd.android.package-archive',
                'Cache-Control' => 'no-cache, must-revalidate',
            ]);
        }

        $adminTools = ['vault_list', 'vault_reveal', 'vault_save', 'vault_delete', 'renewal_list', 'renewal_save', 'renewal_delete', 'admin_settings', 'admin_settings_save'];
        $private = array_merge(['me', 'logout', 'stats', 'posts', 'pages', 'page_update', 'account', 'account_update', 'create', 'update', 'delete', 'category_create', 'category_update', 'category_delete', 'category_reorder', 'media_list', 'media_upload', 'media_update', 'media_delete', 'support_list', 'support_reply', 'support_reply_update', 'support_reply_delete', 'users', 'user_set_admin', 'app_info', 'app_releases', 'app_upload', 'app_set_latest', 'app_delete', 'app_scan', 'announcements', 'announcement_create', 'announcement_update', 'announcement_delete'], $adminTools);
        $requiredMethod = in_array($action, ['me', 'stats', 'posts', 'pages', 'account', 'media_list', 'support_list', 'users', 'app_info', 'app_releases', 'announcements', 'vault_list', 'renewal_list', 'admin_settings'], true) ? 'GET' : 'POST';
        if (in_array($action, $private, true) && $request->method() === $requiredMethod && ! $request->user('divan')) {
            throw new ApiError(401, 'unauthorized', 'ورود منقضی شده است؛ دوباره وارد شوید.');
        }

        if (in_array($action, $adminTools, true)) {
            if ($request->method() !== $requiredMethod) {
                throw new ApiError(405, 'method_not_allowed', 'روش درخواست معتبر نیست.');
            }

            return response()->json(app(AdminTools::class)->handle($action, $request->all(), $request->user('divan')));
        }

        return response()->json($api->handle(
            $request->method(), $action, $request->except(['category_image', 'media_file', 'app_apk']),
            $request->bearerToken(), $request->ip(), null,
            array_filter([
                'category_image' => $request->file('category_image'),
                'media_file' => $request->file('media_file'),
                'app_apk' => $request->file('app_apk'),
            ]),
        ));
    }
}
