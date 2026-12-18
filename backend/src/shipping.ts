export const FREE_SHIPPING_THRESHOLD = 20000;

export type ShippingZone = {
  id: string;
  name: string;
  areas: string;
  cost: number;
};

export const SHIPPING_ZONES: ShippingZone[] = [
  {
    id: 'nairobi-e',
    name: 'Nairobi Zone E',
    areas: 'Riara rd, Ngong rd, Kilimani, Valley Arcade',
    cost: 200,
  },
  {
    id: 'nairobi-d',
    name: 'Nairobi Zone D',
    areas: 'Lavington, Westlands, Upperhill, Naivasha Rd, Kileleshwa, Madaraka, Nairobi West, CBD',
    cost: 300,
  },
  {
    id: 'nairobi-c',
    name: 'Nairobi Zone C',
    areas: 'Karen, Parklands, Spring Valley, Lower Kabete, Uthiru, Kangemi, Langata, South B & C',
    cost: 450,
  },
  {
    id: 'parcel',
    name: 'Parcel Fees',
    areas: 'Outside Nairobi shipping',
    cost: 500,
  },
  {
    id: 'nairobi-b',
    name: 'Nairobi Zone B',
    areas: 'Dagoretti, Ruaka, Kitusuru, Runda, Ngong, Roysambu, Kasarani, Kiambu rd, Kahawa, Kinoo',
    cost: 600,
  },
  {
    id: 'nairobi-a',
    name: 'Nairobi Zone A',
    areas: 'Ruiru, Syokimau, Juja, Kitengela, Embakasi, Utawala and environs',
    cost: 1000,
  },
  {
    id: 'international',
    name: 'Standard International Shipping',
    areas: 'Europe, USA, and the rest of the world',
    cost: 3500,
  },
];

export function findZone(id: string): ShippingZone | undefined {
  return SHIPPING_ZONES.find((zone) => zone.id === id);
}
