import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PagosService } from './pagos.service';
import { ProcesarPagoDto } from './dto/procesar-pago.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';

@Controller('pagos')
export class PagosController {
  constructor(private readonly pagosService: PagosService) {}

  /**
   * Configuración pública de pasarelas (antes que @Get(':id') para que
   * "config" no se interprete como un id de pago).
   */
  @Get('config')
  configPasarela() {
    return this.pagosService.configPasarela();
  }

  @UseGuards(JwtAuthGuard)
  @Get('mios')
  findMisPagos(@Req() req: AuthenticatedRequest) {
    return this.pagosService.findMisPagos(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id')
  findPago(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.pagosService.findPago(id, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/procesar')
  procesarPago(
    @Param('id') id: string,
    @Body() dto: ProcesarPagoDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pagosService.procesarPago(id, req.user.userId, dto);
  }

  /** Crea (o reutiliza) el PaymentIntent de Stripe para este pago. */
  @UseGuards(JwtAuthGuard)
  @Post(':id/stripe/intento')
  crearIntentoStripe(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pagosService.crearIntentoStripe(id, req.user.userId);
  }

  /** Verifica en Stripe el estado real del pago y lo cierra si succeeded. */
  @UseGuards(JwtAuthGuard)
  @Post(':id/stripe/verificar')
  verificarPagoStripe(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pagosService.verificarPagoStripe(id, req.user.userId);
  }
}
