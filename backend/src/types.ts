export type PublicUser = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  role: 'customer' | 'admin' | 'cashier';
  createdAt: string;
};

declare module 'express-serve-static-core' {
  interface Request {
    user?: PublicUser;
    rawBody?: Buffer;
    file?: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    };
  }
}
