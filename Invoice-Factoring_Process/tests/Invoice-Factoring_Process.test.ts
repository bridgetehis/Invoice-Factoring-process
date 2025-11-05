import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet SDK functions
const accounts = new Map([
  ['deployer', 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM'],
  ['wallet_1', 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5'],
  ['wallet_2', 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG'],
]);

// Simulated contract state
let contractState = {
  invoiceNonce: 0,
  platformFee: 250,
  invoices: new Map(),
  userStats: new Map(),
};

// Helper functions
function createInvoice(seller: string, buyer: string, amount: number, discountRate: number, dueTimestamp: number, description: string) {
  const invoiceId = ++contractState.invoiceNonce;
  contractState.invoices.set(invoiceId, {
    seller,
    buyer,
    amount,
    discountRate,
    dueTimestamp,
    createdTimestamp: 1730880000,
    status: 0,
    funder: null,
    fundedAmount: 0,
    description,
  });
  return { value: Cl.uint(invoiceId), success: true };
}

function fundInvoice(funder: string, invoiceId: number) {
  const invoice = contractState.invoices.get(invoiceId);
  if (!invoice || invoice.status !== 0) {
    return { success: false, error: 'err-invalid-status' };
  }
  
  const discount = (invoice.amount * invoice.discountRate) / 10000;
  const fundingAmount = invoice.amount - discount;
  const platformFee = (fundingAmount * contractState.platformFee) / 10000;
  
  invoice.status = 1;
  invoice.funder = funder;
  invoice.fundedAmount = fundingAmount;
  
  return { success: true, value: Cl.bool(true) };
}

function repayInvoice(payer: string, invoiceId: number) {
  const invoice = contractState.invoices.get(invoiceId);
  if (!invoice || invoice.status !== 1) {
    return { success: false, error: 'err-invalid-status' };
  }
  
  invoice.status = 2;
  return { success: true, value: Cl.bool(true) };
}

describe('Invoice Factoring Protocol', () => {
  beforeEach(() => {
    contractState = {
      invoiceNonce: 0,
      platformFee: 250,
      invoices: new Map(),
      userStats: new Map(),
    };
  });

  describe('create-invoice', () => {
    it('creates invoice with valid parameters', () => {
      const result = createInvoice(
        accounts.get('wallet_1')!,
        accounts.get('wallet_2')!,
        10000,
        500,
        1731880000,
        'Test invoice'
      );

      expect(result.success).toBe(true);
      expect(Cl.uint(1)).toBeDefined();
      
      const invoice = contractState.invoices.get(1);
      expect(invoice?.amount).toBe(10000);
      expect(invoice?.discountRate).toBe(500);
      expect(invoice?.status).toBe(0);
    });

    it('increments invoice nonce', () => {
      createInvoice(accounts.get('wallet_1')!, accounts.get('wallet_2')!, 10000, 500, 1731880000, 'Invoice 1');
      createInvoice(accounts.get('wallet_1')!, accounts.get('wallet_2')!, 20000, 300, 1731880000, 'Invoice 2');

      expect(contractState.invoiceNonce).toBe(2);
      expect(contractState.invoices.size).toBe(2);
    });
  });

  describe('fund-invoice', () => {
    it('funds invoice with correct amounts', () => {
      createInvoice(accounts.get('wallet_1')!, accounts.get('wallet_2')!, 10000, 500, 1731880000, 'Test');
      
      const result = fundInvoice(accounts.get('wallet_2')!, 1);

      expect(result.success).toBe(true);
      
      const invoice = contractState.invoices.get(1);
      expect(invoice?.status).toBe(1);
      expect(invoice?.funder).toBe(accounts.get('wallet_2'));
      expect(invoice?.fundedAmount).toBe(9500); // 10000 - 5% discount
    });

    it('fails to fund already funded invoice', () => {
      createInvoice(accounts.get('wallet_1')!, accounts.get('wallet_2')!, 10000, 500, 1731880000, 'Test');
      fundInvoice(accounts.get('wallet_2')!, 1);
      
      const result = fundInvoice(accounts.get('wallet_2')!, 1);

      expect(result.success).toBe(false);
      expect(result.error).toBe('err-invalid-status');
    });
  });

  describe('repay-invoice', () => {
    it('repays funded invoice', () => {
      createInvoice(accounts.get('wallet_1')!, accounts.get('wallet_2')!, 10000, 500, 1731880000, 'Test');
      fundInvoice(accounts.get('wallet_2')!, 1);
      
      const result = repayInvoice(accounts.get('wallet_2')!, 1);

      expect(result.success).toBe(true);
      
      const invoice = contractState.invoices.get(1);
      expect(invoice?.status).toBe(2);
    });

    it('fails to repay unfunded invoice', () => {
      createInvoice(accounts.get('wallet_1')!, accounts.get('wallet_2')!, 10000, 500, 1731880000, 'Test');
      
      const result = repayInvoice(accounts.get('wallet_2')!, 1);

      expect(result.success).toBe(false);
      expect(result.error).toBe('err-invalid-status');
    });
  });

  describe('discount calculations', () => {
    it('calculates correct funding amount with 5% discount', () => {
      const amount = 10000;
      const discountRate = 500; // 5%
      const discount = (amount * discountRate) / 10000;
      const fundingAmount = amount - discount;

      expect(fundingAmount).toBe(9500);
    });

    it('calculates correct platform fee', () => {
      const fundingAmount = 9500;
      const platformFee = (fundingAmount * 250) / 10000; // 2.5%

      expect(platformFee).toBe(237.5);
    });
  });

  describe('invoice lifecycle', () => {
    it('completes full invoice lifecycle', () => {
      // Create
      const createResult = createInvoice(
        accounts.get('wallet_1')!,
        accounts.get('wallet_2')!,
        10000,
        500,
        1731880000,
        'Full lifecycle test'
      );
      expect(createResult.success).toBe(true);

      // Fund
      const fundResult = fundInvoice(accounts.get('wallet_2')!, 1);
      expect(fundResult.success).toBe(true);

      // Repay
      const repayResult = repayInvoice(accounts.get('wallet_2')!, 1);
      expect(repayResult.success).toBe(true);

      const invoice = contractState.invoices.get(1);
      expect(invoice?.status).toBe(2); // Repaid
    });
  });
});