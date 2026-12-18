import { GasPriceTypes } from '@/providers/common/types';

export interface FeeDescription {
  title: string;
  description: string;
  eta: string;
}

/** Labels and rough confirmation times for each fee tier. */
export const FeeDescriptions: Record<GasPriceTypes, FeeDescription> = {
  [GasPriceTypes.ECONOMY]: {
    title: 'Economy',
    description: 'Will likely go through unless activity increases',
    eta: '5 mins',
  },
  [GasPriceTypes.REGULAR]: {
    title: 'Recommended',
    description: 'Will reliably go through in most scenarios',
    eta: '2 mins',
  },
  [GasPriceTypes.FAST]: {
    title: 'Higher priority',
    description: 'Will go through even if there is a sudden activity increase',
    eta: '1 mins',
  },
  [GasPriceTypes.FASTEST]: {
    title: 'Highest priority',
    description: 'Will go through, fast, in 99.99% of the cases',
    eta: '30 secs',
  },
};
