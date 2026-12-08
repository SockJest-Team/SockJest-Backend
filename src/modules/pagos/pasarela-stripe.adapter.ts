import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

@Injectable()
export class PasarelaStripeAdapter {
  private readonly logger = new Logger(PasarelaStripeAdapter.name);
  private cliente: Stripe | null = null;
  private modoDetectado: 'test' | 'live' | null = null;

  get configurada(): boolean {
    return Boolean(process.env.STRIPE_SECRET_KEY);
  }

  get modo(): 'test' | 'live' {
    return this.modoDetectado ?? this.detectarModo();
  }

  get publishableKey(): string | null {
    return process.env.STRIPE_PUBLISHABLE_KEY ?? null;
  }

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
