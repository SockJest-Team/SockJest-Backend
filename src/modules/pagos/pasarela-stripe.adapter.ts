import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

/**
 * Adaptador de Stripe — la pasarela REAL de pagos.
 *
 * Se activa solo si el backend tiene STRIPE_SECRET_KEY en su .env; si no,
 * la plataforma sigue usando la pasarela simulada (todo funciona igual).
 *
 * Dos modos con la MISMA variable de entorno:
 *  - sk_test_…  → modo pruebas: tarjetas de test (4242…), no se mueve dinero.
 *  - sk_live_…  → modo real: cobra de verdad a las tarjetas.
 * El modo se detecta del prefijo de la key y se guarda en cada pago.
 */
@Injectable()
export class PasarelaStripeAdapter {
  private readonly logger = new Logger(PasarelaStripeAdapter.name);
  private cliente: Stripe | null = null;
  private modoDetectado: 'test' | 'live' | null = null;

  /** ¿Hay key de Stripe configurada en el .env del backend? */
  get configurada(): boolean {
    return Boolean(process.env.STRIPE_SECRET_KEY);
  }

  /** 'test' con sk_test_… y 'live' con sk_live_…. */
  get modo(): 'test' | 'live' {
    return this.modoDetectado ?? this.detectarModo();
  }

  /** Llave publicable (es PÚBLICA por diseño: viaja al navegador). */
  get publishableKey(): string | null {
    return process.env.STRIPE_PUBLISHABLE_KEY ?? null;
  }

  /** Cliente de Stripe con inicialización perezosa y cacheada. */
  obtenerCliente(): Stripe {
    if (this.cliente) return this.cliente;

    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      throw apiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCodes.PASARELA_NO_CONFIGURADA,
        'La pasarela de pagos real no está configurada en este servidor.',
      );
    }

    this.modoDetectado = this.detectarModo();
    this.cliente = new Stripe(key);
    this.logger.log(`Stripe listo — modo ${this.modoDetectado.toUpperCase()}`);
    return this.cliente;
  }

  private detectarModo(): 'test' | 'live' {
    const key = process.env.STRIPE_SECRET_KEY ?? '';
    return key.startsWith('sk_live') ? 'live' : 'test';
  }
}
