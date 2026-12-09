import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApelacionesService } from './apelaciones.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { ApelacionPublicaDto } from './dto/apelacion-publica.dto';
import { ResolverApelacionDto } from './dto/resolver-apelacion.dto';

@Controller('apelaciones')
export class ApelacionesController {
  constructor(private readonly service: ApelacionesService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  crear(@Body() body: { motivo: string }, @Req() req: AuthenticatedRequest) {
    return this.service.crear(req.user.userId, body.motivo);
  }

  @Post('publica')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  crearPublica(@Body() dto: ApelacionPublicaDto) {
    return this.service.crearSinAuth(dto.correo, dto.motivo);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  @Get()
  findAll() {
    return this.service.findAll();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  @Patch(':id/resolver')
  resolver(@Param('id') id: string, @Body() dto: ResolverApelacionDto) {
    return this.service.resolver(id, dto.estado, dto.respuesta);
  }
}
