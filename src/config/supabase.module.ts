import { Global, Module } from '@nestjs/common';
import { SupabaseProvider, SupabaseStorageProvider } from './supabase.provider';

@Global()
@Module({
  providers: [SupabaseProvider, SupabaseStorageProvider],
  exports: [SupabaseProvider, SupabaseStorageProvider],
})
export class SupabaseModule {}
