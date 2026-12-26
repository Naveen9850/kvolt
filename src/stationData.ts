import stationRecords from './stations.json';

export type Connector = {
  type: string;
  maxKw: number | null;
  current: 'AC' | 'DC' | null;
};

export type Station = {
  slug: string;
  name: string;
  address: string;
  city: string;
  state: string;
  lat: number | null;
  lng: number | null;
  googleMapsUrl: string | null;
  hours: string | null;
  status: 'Open' | 'Coming soon';
  chargerPowerKw: number | null;
  photo: string | null;
  price: string | null;
  access: 'Public' | 'Private' | null;
  connectors: Connector[];
  phone: string | null;
  note?: string;
};

export const stations: Station[] = stationRecords as Station[];

export function directionsUrl(s: Station): string | null {
  return s.lat !== null && s.lng !== null
    ? `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
    : s.googleMapsUrl;
}

export const contact = {
  supportEmail: 'kaumudienergies@gmail.com',
  supportPhone: '+919121501455',
  supportPhoneDisplay: '91215 01455',
  whatsapp: '919121501455',
  supportHours: 'Mon–Sat, 10:00 AM–6:00 PM',
  stationHours: 'Open 24/7',
  playStoreUrl: 'https://play.google.com/store/apps/details?id=com.kvolt',
  appStoreUrl: null as string | null,
  privacyUrl: null as string | null,
  termsUrl: null as string | null,
};

export const telHref = `tel:${contact.supportPhone}`;
export const whatsappHref = `https://wa.me/${contact.whatsapp}`;
export const mailHref = `mailto:${contact.supportEmail}`;
