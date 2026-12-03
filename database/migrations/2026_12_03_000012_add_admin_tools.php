<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('divan_admin_secrets')) {
            Schema::create('divan_admin_secrets', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->string('owner_username', 50)->index();
                $table->string('title', 120);
                $table->string('login_name', 255)->nullable();
                $table->string('website', 500)->nullable();
                $table->text('encrypted_password');
                $table->text('notes')->nullable();
                $table->timestamps();
                $table->charset = 'utf8mb4';
                $table->collation = 'utf8mb4_unicode_ci';
            });
        }

        if (! Schema::hasTable('divan_admin_renewals')) {
            Schema::create('divan_admin_renewals', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->string('owner_username', 50)->index();
                $table->string('title', 120);
                $table->date('expires_on')->index();
                $table->unsignedSmallInteger('notify_days')->default(7);
                $table->string('admin_mobile', 15);
                $table->date('last_notified_for')->nullable();
                $table->timestamps();
                $table->charset = 'utf8mb4';
                $table->collation = 'utf8mb4_unicode_ci';
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('divan_admin_renewals');
        Schema::dropIfExists('divan_admin_secrets');
    }
};
