import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { apiError } from '../../common/utils/api-error';
import { ErrorCodes } from '../../common/constants/error-codes';
import {
  MAX_IMAGEN_BYTES,
  TIPOS_IMAGEN_PERMITIDOS,
} from './constants/imagenes.constants';
import 'multer';

export interface ResultadoVerificacionImagen {
  url: string;
  origen: 'link' | 'upload';
}

@Injectable()
export class ImagenesService {
  private readonly logger = new Logger(ImagenesService.name);

  constructor(

    @Inject('SUPABASE_STORAGE_CLIENT')
    private readonly supabaseStorage: SupabaseClient,
  ) {}

  private async asegurarUrlPublica(url: string): Promise<void> {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') {
      throw new Error('protocolo no permitido');
    }
    const esLocal =
      /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.)/.test(
        hostname,
      ) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
      hostname === '[::1]' ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.local');
    if (esLocal) throw new Error('host interno');

    const { address } = await lookup(hostname, { family: 0 });
    const ipPrivada =
      /^(10\.|127\.|0\.0\.0\.0|169\.254\.|192\.168\.)/.test(address) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(address) ||
      address === '::1' ||
      /^(f[cd]|fe[89ab])/.test(address);
    if (ipPrivada) throw new Error('IP interna');
  }

  async verificarUrl(url: string): Promise<ResultadoVerificacionImagen> {
    if (!/^https?:\/\//i.test(url)) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_INVALIDA,
        'El enlace debe empezar con http:// o https://.',
      );
    }

    try {
      await this.asegurarUrlPublica(url);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_NO_ACCESIBLE,
        'No se permiten enlaces internos o locales.',
      );
    }

    let actual = url;
    let respuesta: Response | null = null;
    try {
      for (let salto = 0; salto <= 3; salto++) {
        respuesta = await fetch(actual, {
          method: 'HEAD',
          redirect: 'manual',
          signal: AbortSignal.timeout(8_000),
        });
        if (respuesta.status >= 300 && respuesta.status < 400) {
          const destino = respuesta.headers.get('location');
          if (!destino || salto === 3) {
            throw apiError(
              HttpStatus.BAD_REQUEST,
              ErrorCodes.IMAGEN_NO_ACCESIBLE,
              'El enlace tiene demasiadas redirecciones.',
            );
          }
          actual = new URL(destino, actual).toString();
          try {
            await this.asegurarUrlPublica(actual);
          } catch {
            throw apiError(
              HttpStatus.BAD_REQUEST,
              ErrorCodes.IMAGEN_NO_ACCESIBLE,
              'El enlace redirige a un destino interno o no permitido.',
            );
          }
          continue;
        }
        break;
      }
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_NO_ACCESIBLE,
        'No pudimos acceder al enlace. Revísalo e intenta de nuevo.',
      );
    }

    if (!respuesta || !respuesta.ok) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_NO_ACCESIBLE,
        'El enlace no respondió correctamente.',
      );
    }

    const tipo = respuesta.headers.get('content-type')?.split(';')[0] ?? '';
    if (!TIPOS_IMAGEN_PERMITIDOS.includes(tipo)) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_INVALIDA,
        'El enlace no apunta a una imagen válida (JPG, PNG o WebP).',
      );
    }

    const tamano = Number(respuesta.headers.get('content-length') ?? 0);
    if (tamano > MAX_IMAGEN_BYTES) {
      throw apiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        ErrorCodes.IMAGEN_MUY_GRANDE,
        'La imagen del enlace supera el máximo de 5 MB.',
      );
    }

    return { url, origen: 'link' };
  }

  async subirArchivo(
    archivo: Express.Multer.File,
  ): Promise<ResultadoVerificacionImagen> {
    if (!TIPOS_IMAGEN_PERMITIDOS.includes(archivo.mimetype)) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_INVALIDA,
        'Solo se aceptan imágenes JPG, PNG o WebP.',
      );
    }
    if (archivo.size > MAX_IMAGEN_BYTES) {
      throw apiError(
        HttpStatus.PAYLOAD_TOO_LARGE,
        ErrorCodes.IMAGEN_MUY_GRANDE,
        'La imagen supera el máximo de 5 MB.',
      );
    }

    try {
      const meta = await sharp(archivo.buffer).metadata();
      if (!meta.width || meta.width < 200 || !meta.format) {
        throw apiError(
          HttpStatus.BAD_REQUEST,
          ErrorCodes.IMAGEN_INVALIDA,
          'La imagen es muy pequeña o inválida (mínimo 200px de ancho).',
        );
      }
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw apiError(
        HttpStatus.BAD_REQUEST,
        ErrorCodes.IMAGEN_INVALIDA,
        'El archivo está corrupto o no es una imagen.',
      );
    }

    const bufferOptimizado = await sharp(archivo.buffer)
      .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();

    const ruta = `subastas/${Date.now()}-${randomUUID()}.webp`;
    const { error } = await this.supabaseStorage.storage
      .from('imagenes')
      .upload(ruta, bufferOptimizado, { contentType: 'image/webp' });

    if (error) {
      this.logger.error('Supabase storage upload falló:', error.message);
      throw apiError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCodes.ERROR_SUBIDA,
        'No pudimos guardar la imagen. Intenta de nuevo.',
      );
    }

    const { data } =
      this.supabaseStorage.storage.from('imagenes').getPublicUrl(ruta);
    return { url: data.publicUrl, origen: 'upload' };
  }
}
