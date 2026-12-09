import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

const INTERVALO_MS = 11 * 60 * 1000;

@Injectable()
export class KeepAliveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KeepAliveService.name);
  private temporizador: ReturnType<typeof setInterval> | null = null;

  onModuleInit(): void {
    const base = (process.env.RENDER_EXTERNAL_URL ?? process.env.KEEP_ALIVE_URL ?? '').trim().replace(/\/$/, '');
    if (!base.startsWith('https://')) return;
    const destino = `${base}/api/subastas?limit=1`;
    this.logger.log(`keep-alive activo cada 11 min hacia ${destino}`);
    this.temporizador = setInterval(() => {
      fetch(destino, { cache: 'no-store' })
        .then((res) => {
          if (!res.ok) this.logger.warn(`keep-alive respondio ${res.status}`);
        })
        .catch((err) => this.logger.warn(`keep-alive fallo: ${err?.message ?? err}`));
    }, INTERVALO_MS);
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }
}
