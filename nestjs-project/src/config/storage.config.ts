import { registerAs } from '@nestjs/config';

export default registerAs('storage', () => ({
  bucket: process.env.S3_BUCKET!,
  endpoint: process.env.S3_ENDPOINT,
  // Usado só para assinar URLs entregues ao cliente, que está fora da rede Docker.
  publicEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT,
}));
