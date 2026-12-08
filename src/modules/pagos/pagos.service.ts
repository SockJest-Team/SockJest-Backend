import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Pagos } from '../../entities/Pagos';
import { Subastas } from '../../entities/Subastas';
import { Notificaciones } from '../../entities/Notificaciones';
import { Usuarios } from '../../entities/Usuarios';
import { EnviosPedidos } from '../../entities/EnviosPedidos';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { EmailService } from '../email/email.service';
import {
  PasarelaSimuladaAdapter,
  PasarelaPagoAdapter,
} from './pasarela-simulada.adapter';
import { PasarelaStripeAdapter } from './pasarela-stripe.adapter';
import { ProcesarPagoDto } from './dto/procesar-pago.dto';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';

const MONEDA = 'cop';

const MONTO_MINIMO_COP = 2_000;

@Injectable()
export class PagosService {
  private readonly logger = new Logger(PagosService.name);

  constructor(
    @InjectRepository(Pagos) private readonly pagosRepo: Repository<Pagos>,
    @InjectRepository(Subastas)
    private readonly subastasRepo: Repository<Subastas>,
    @InjectRepository(Usuarios)
    private readonly usuariosRepo: Repository<Usuarios>,
    private readonly pasarela: PasarelaSimuladaAdapter,
    private readonly pasarelaStripe: PasarelaStripeAdapter,
    private readonly notificationsGateway: NotificationsGateway,
    private readonly emailService: EmailService,
  ) {}

  configPasarela() {
    const stripeActiva = this.pasarelaStripe.configurada;
    return {
      gatewayLocal: true,
      stripe: stripeActiva,
      modo: stripeActiva ? this.pasarelaStripe.modo : null,
      publishableKey: stripeActiva
        ? (this.pasarelaStripe.publishableKey ?? null)
        : null,
      moneda: MONEDA,
    };
  }

  async findMisPagos(userId: string) {
    const pagos = await this.pagosRepo.find({
      where: { idComprador: { idUsuario: userId } as Pagos['idComprador'] },
      relations: ['idSubasta2'],
      order: { estado: 'ASC', fechaLimite: 'ASC' },
    });

    return pagos.map((p) => this.mapearPago(p));
  }

  async findPago(idPago: string, userId: string) {
    const pago = await this.pagoConRelaciones(idPago);

    this.asegurarDueno(pago, userId);
    return this.mapearPago(pago);
  }

  async procesarPago(idPago: string, userId: string, dto: ProcesarPagoDto) {
    const pago = await this.pagoConRelaciones(idPago);

    this.asegurarDueno(pago, userId);

    if (pago.pasarela === 'Stripe') {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PASARELA_INVALIDA,
        'Este pago se gestiona con la pasarela Stripe: usa el formulario de Stripe.',
      );
    }

    if (pago.estado === 'Pagado') {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PAGO_YA_PROCESADO,
        'Este pago ya fue procesado exitosamente.',
      );
    }
    if (pago.estado !== 'Pendiente') {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PAGO_VENCIDO,
        `Este pago está en estado "${pago.estado}" y ya no puede pagarse.`,
      );
    }
    if (pago.fechaLimite < new Date()) {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PAGO_VENCIDO,
        'El plazo de 48 horas expiró. El lote pasa al siguiente postor.',
      );
    }

    const monto = parseFloat(pago.monto);
    const resultado = await this.pasarela.procesar(monto, dto);

    if (!resultado.exitosa) {
      throw apiError(
        HttpStatus.PAYMENT_REQUIRED,
        ErrorCodes.DATOS_TARJETA_INVALIDOS,
        resultado.mensaje,
      );
    }

    pago.estado = 'Pagado';
    pago.fechaPago = new Date();
    pago.referenciaPasarela = resultado.referencia;
    await this.pagosRepo.save(pago);

    const pagoMapeado = this.mapearPago(pago);

    await this.notificarPagoExitoso(pago, resultado.metodo);

    this.logger.log(
      `Pago ${idPago} procesado: $${monto.toFixed(2)} → ${resultado.referencia}`,
    );

    return {
      ...pagoMapeado,
      metodo: resultado.metodo,
      mensaje: '¡Pago confirmado! El subastador ha sido notificado.',
    };
  }

  async crearIntentoStripe(idPago: string, userId: string) {
    const pago = await this.pagoConRelaciones(idPago);
    this.asegurarDueno(pago, userId);

    if (pago.estado === 'Pagado') {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PAGO_YA_PROCESADO,
        'Este pago ya fue procesado exitosamente.',
      );
    }
    if (pago.estado !== 'Pendiente' || pago.fechaLimite < new Date()) {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PAGO_VENCIDO,
        'El plazo de este pago ya expiró.',
      );
    }

    const stripe = this.pasarelaStripe.obtenerCliente();
    const modo = this.pasarelaStripe.modo;

    if (pago.stripeIntentId && pago.modoPasarela === modo) {
      try {
        const existente = await stripe.paymentIntents.retrieve(
          pago.stripeIntentId,
        );
        if (existente.status !== 'succeeded') {
          return {
            clientSecret: existente.client_secret,
            publishableKey: this.pasarelaStripe.publishableKey,
            modo,
            monto: pago.monto,
            moneda: MONEDA,
          };
        }
      } catch {

      }
    }

    const montoPesos = Math.round(parseFloat(pago.monto));
    if (montoPesos < MONTO_MINIMO_COP) {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PAGO_VENCIDO,
        `Stripe no permite cobros menores a $${MONTO_MINIMO_COP.toLocaleString('es-CO')} COP. Edita el lote con un precio base más alto.`,
      );
    }
    const intent = await stripe.paymentIntents.create({
      amount: montoPesos * 100,
      currency: MONEDA,
      automatic_payment_methods: { enabled: true },
      metadata: {
        idPago: pago.idPago,
        idSubasta: pago.idSubasta,
        titulo: pago.idSubasta2?.titulo?.slice(0, 120) ?? 'Lote LiveBid',
      },
    });

    pago.pasarela = 'Stripe';
    pago.stripeIntentId = intent.id;
    pago.modoPasarela = modo;
    await this.pagosRepo.save(pago);

    this.logger.log(
      `PaymentIntent ${intent.id} creado (${modo}) para pago ${idPago}: $${montoPesos} ${MONEDA.toUpperCase()}`,
    );

    return {
      clientSecret: intent.client_secret,
      publishableKey: this.pasarelaStripe.publishableKey,
      modo,
      monto: pago.monto,
      moneda: MONEDA,
    };
  }

  async verificarPagoStripe(idPago: string, userId: string) {
    const pago = await this.pagoConRelaciones(idPago);
    this.asegurarDueno(pago, userId);

    if (pago.estado === 'Pagado') {
      return { pagado: true, ...this.mapearPago(pago) };
    }

    if (pago.pasarela !== 'Stripe' || !pago.stripeIntentId) {
      throw apiError(
        HttpStatus.CONFLICT,
        ErrorCodes.PASARELA_INVALIDA,
        'Este pago no tiene un intento de Stripe activo.',
      );
    }

    const stripe = this.pasarelaStripe.obtenerCliente();
    const intent = await stripe.paymentIntents.retrieve(pago.stripeIntentId);

    if (intent.status !== 'succeeded') {
      return {
        pagado: false,
        estadoStripe: intent.status,
        mensaje:
          intent.status === 'requires_payment_method'
            ? 'El pago no se completó. Verifica los datos de la tarjeta.'
            : `El pago está en estado "${intent.status}".`,
      };
    }

    pago.estado = 'Pagado';
    pago.fechaPago = new Date();
    pago.referenciaPasarela = intent.id;
    await this.pagosRepo.save(pago);

    const pagoMapeado = this.mapearPago(pago);
    await this.notificarPagoExitoso(pago, 'Stripe (tarjeta)');
    this.logger.log(
      `Pago ${idPago} confirmado vía Stripe (${pago.modoPasarela}): ${intent.id}`,
    );

    return {
      pagado: true,
      ...pagoMapeado,
      mensaje: '¡Pago confirmado! El subastador ha sido notificado.',
    };
  }

  private async notificarPagoExitoso(
    pago: Pagos,
    metodoPago?: string,
  ): Promise<void> {
    try {
      const subasta = pago.idSubasta2;
      const subastadorId = subasta?.idSubastador?.idUsuario;
      const compradorId = pago.idComprador?.idUsuario;

      const envio = await this.pagosRepo.manager
        .getRepository(EnviosPedidos)
        .findOne({
          where: { idSubasta: subasta?.idSubasta ?? pago.idSubasta },
        });
      const datosEnvio = envio
        ? {
            ciudad: envio.ciudad,
            regionNombre: envio.regionNombre,
            pais: envio.pais,
            direccion: envio.direccion,
          }
        : null;

      if (subastadorId) {
        await this.pagosRepo.manager.getRepository(Notificaciones).save(
          this.pagosRepo.manager.getRepository(Notificaciones).create({
            idUsuario: subastadorId,
            idUsuario2: {
              idUsuario: subastadorId,
            } as Notificaciones['idUsuario2'],
            idSubasta: {
              idSubasta: subasta.idSubasta,
            } as Notificaciones['idSubasta'],
            tipo: 'PagoConfirmado',
            mensaje: `El ganador pagó «${subasta.titulo}» ($${pago.monto}). Coordinen el envío del producto.`,
            canal: 'WebSocket',
          }),
        );

        this.notificationsGateway.notificarUsuario(subastadorId, {
          tipo: 'VICTORIA',
          titulo: '¡Venta confirmada!',
          mensaje: `El ganador pagó «${subasta.titulo}» ($${pago.monto}). Coordinen el envío.`,
          idSubasta: subasta.idSubasta,
        });

        const [subastador] = await this.usuariosRepo.find({
          where: { idUsuario: subastadorId },
        });
        if (subastador) {
          await this.emailService.correoPagoConfirmadoSubastador(
            { email: subastador.correo, nombre: subastador.nombreCompleto },
            {
              titulo: subasta.titulo,
              monto: pago.monto,
              referencia: pago.referenciaPasarela ?? '',
            },
          );
        }
      }

      if (compradorId) {
        const [comprador] = await this.usuariosRepo.find({
          where: { idUsuario: compradorId },
        });
        if (comprador) {
          await this.emailService.correoPagoConfirmadoComprador(
            { email: comprador.correo, nombre: comprador.nombreCompleto },
            {
              titulo: subasta.titulo,
              monto: pago.monto,
              referencia: pago.referenciaPasarela ?? '',
              metodo:
                metodoPago ??
                (pago.pasarela === 'Stripe'
                  ? 'Stripe (tarjeta)'
                  : 'Tarjeta'),
              fecha: pago.fechaPago,
              idPago: pago.idPago,
              envio: datosEnvio,
            },
          );
        }
      }
    } catch (e) {
      this.logger.warn(
        `Notificaciones post-pago fallaron (pago ${pago.idPago}): ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  private async pagoConRelaciones(idPago: string): Promise<Pagos> {
    if (!idPago || ['undefined', 'null', ''].includes(idPago)) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        ErrorCodes.PAGO_NO_ENCONTRADO,
        'Pago inválido.',
      );
    }
    const pago = await this.pagosRepo.findOne({
      where: { idPago },
      relations: ['idSubasta2', 'idSubasta2.idSubastador', 'idComprador'],
    });
    if (!pago) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        ErrorCodes.PAGO_NO_ENCONTRADO,
        'Este pago no existe.',
      );
    }
    return pago;
  }

  private asegurarDueno(pago: Pagos, userId: string): void {
    if (pago.idComprador?.idUsuario !== userId) {
      throw apiError(
        HttpStatus.FORBIDDEN,
        ErrorCodes.PAGO_NO_PROPIO,
        'Este pago pertenece a otro usuario. Inicia sesión con la cuenta que ganó la subasta para pagarlo.',
      );
    }
  }

  private mapearPago(p: Pagos) {
    return {
      idPago: p.idPago,
      idSubasta: p.idSubasta,
      tituloSubasta: p.idSubasta2?.titulo ?? 'Subasta',
      monto: p.monto,
      estado: p.estado,
      fechaLimite: p.fechaLimite,
      fechaPago: p.fechaPago,
      referenciaPasarela: p.referenciaPasarela,
      politicaEnvio: p.idSubasta2?.politicaEnvio ?? '',
      pasarela: p.pasarela ?? 'Interna',
      modoPasarela: p.modoPasarela ?? null,
    };
  }
}
