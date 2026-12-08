import 'dotenv/config';
import { buildSeedData, ORG_ID } from '../src/data/seedData';
import { disconnectPrisma, getPrismaClient, isDatabaseConfigured } from '../src/db/prisma';
import { withPrismaTransaction } from '../src/db/transactions';

const DEV_ALLOWED_ENVS = new Set(['development', 'test', 'local', '']);

async function runDevSeed() {
  const nodeEnv = (process.env.NODE_ENV || '').toLowerCase();
  if (!DEV_ALLOWED_ENVS.has(nodeEnv) && process.env.ALLOW_DEV_SEED !== 'true') {
    throw new Error(
      `Refusing to run development seed in NODE_ENV="${process.env.NODE_ENV}". Set ALLOW_DEV_SEED=true only if explicitly intended.`
    );
  }

  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL must be configured before running prisma/seed.ts.');
  }

  const seed = buildSeedData('seed_dev_admin');
  const prisma = getPrismaClient();

  await withPrismaTransaction(
    async (tx) => {
      // 1. Tenant Company & Main Branch (non-destructive upserts)
      await tx.company.upsert({
        where: { orgId: ORG_ID },
        update: {},
        create: {
          id: 'comp_farmer_trust_main',
          orgId: ORG_ID,
          code: 'COMP-01',
          name: 'الوكالة الزراعية الرئيسية (أمانات المزارعين)',
          taxNo: '300100200',
          phone: '777000100',
          address: 'صنعاء - سوق الجملة المركزي',
          defaultCurrencyCode: 'YER',
          isActive: true,
          schemaVersion: 2,
          createdBy: 'seed_dev_admin',
        },
      });

      await tx.branch.upsert({
        where: { id: 'branch_main' },
        update: {},
        create: {
          id: 'branch_main',
          orgId: ORG_ID,
          branchId: 'branch_main',
          code: 'BR-01',
          name: 'الوكالة',
          city: 'صنعاء',
          warehouseName: 'المخزن الرئيسي - الوكالة',
          isMain: true,
          isActive: true,
          schemaVersion: 2,
          createdBy: 'seed_dev_admin',
        },
      });

      // 2. Currencies & Catalogs
      for (const cur of seed.currencies) {
        await tx.currency.upsert({
          where: { id: cur.id },
          update: {},
          create: {
            id: cur.id,
            orgId: cur.orgId,
            code: cur.code,
            name: cur.name,
            symbol: cur.symbol,
            fractionName: cur.fractionName,
            exchangeRate: cur.exchangeRate,
            isDefault: cur.isDefault,
            isActive: cur.isActive,
            createdBy: cur.createdBy,
          },
        });
      }

      for (const unit of seed.measureUnits) {
        await tx.measureUnit.upsert({
          where: { id: unit.id },
          update: {},
          create: {
            id: unit.id,
            orgId: unit.orgId,
            code: unit.code,
            name: unit.name,
            symbol: unit.symbol,
            approxKg: unit.approxKg,
            notes: unit.notes,
            createdBy: unit.createdBy,
          },
        });
      }

      for (const item of seed.produceItems) {
        await tx.produceItem.upsert({
          where: { id: item.id },
          update: {},
          create: {
            id: item.id,
            orgId: item.orgId,
            code: item.code,
            name: item.name,
            category: item.category,
            defaultUnit: item.defaultUnit,
            defaultPrice: item.defaultPrice,
            notes: item.notes,
            isActive: item.isActive,
            createdBy: item.createdBy,
          },
        });
      }

      // 3. Groups & Hierarchical Chart of Accounts
      for (const sg of seed.supplierGroups) {
        await tx.supplierGroup.upsert({
          where: { id: sg.id },
          update: {},
          create: {
            id: sg.id,
            orgId: sg.orgId,
            code: sg.code,
            name: sg.name,
            defaultCommissionRate: sg.defaultCommissionRate,
            region: sg.region,
            notes: sg.notes,
            isActive: sg.isActive,
            createdBy: sg.createdBy,
          },
        });
      }

      for (const cg of seed.customerGroups) {
        await tx.customerGroup.upsert({
          where: { id: cg.id },
          update: {},
          create: {
            id: cg.id,
            orgId: cg.orgId,
            code: cg.code,
            name: cg.name,
            defaultCreditLimit: cg.defaultCreditLimit,
            defaultDiscountRate: cg.defaultDiscountRate,
            notes: cg.notes,
            isActive: cg.isActive,
            createdBy: cg.createdBy,
          },
        });
      }

      for (const ag of seed.accountGroups) {
        await tx.accountGroup.upsert({
          where: { id: ag.id },
          update: {},
          create: {
            id: ag.id,
            orgId: ag.orgId,
            code: ag.code,
            name: ag.name,
            category: ag.category,
            nature: ag.nature,
            notes: ag.notes,
            isActive: ag.isActive,
            createdBy: ag.createdBy,
          },
        });
      }

      // Sort chart accounts so parents are always inserted before children
      const orderedAccounts = [...seed.chartAccounts].sort((a, b) => a.code.length - b.code.length);
      for (const acc of orderedAccounts) {
        await tx.chartAccount.upsert({
          where: { id: acc.id },
          update: {},
          create: {
            id: acc.id,
            orgId: acc.orgId,
            code: acc.code,
            name: acc.name,
            parentId: acc.parentId,
            groupId: acc.groupId,
            category: acc.category,
            nature: acc.nature,
            isGroup: acc.isGroup,
            isSystem: acc.isSystem,
            openingBalance: acc.openingBalance,
            linkedEntity: acc.linkedEntity,
            createdBy: acc.createdBy,
          },
        });
      }

      // 4. Cashboxes & Parties
      for (const cb of seed.cashboxes) {
        await tx.cashbox.upsert({
          where: { id: cb.id },
          update: {},
          create: {
            id: cb.id,
            orgId: cb.orgId,
            name: cb.name,
            kind: cb.kind ?? 'cashbox',
            accountNumber: cb.accountNumber ?? null,
            bankName: cb.bankName ?? null,
            currencyCode: cb.currencyCode,
            openingBalance: cb.openingBalance,
            createdBy: cb.createdBy,
          },
        });
      }

      for (const brk of seed.brokers) {
        await tx.brokerEmployee.upsert({
          where: { id: brk.id },
          update: {},
          create: {
            id: brk.id,
            orgId: brk.orgId,
            code: brk.code,
            name: brk.name,
            role: brk.role,
            phone: brk.phone,
            commissionShare: brk.commissionShare,
            openingBalance: brk.openingBalance,
            createdBy: brk.createdBy,
          },
        });
      }

      for (const frm of seed.farmers) {
        await tx.farmerSupplier.upsert({
          where: { id: frm.id },
          update: {},
          create: {
            id: frm.id,
            orgId: frm.orgId,
            code: frm.code,
            externalRef: frm.externalRef,
            name: frm.name,
            phone: frm.phone,
            region: frm.region,
            groupId: frm.groupId,
            openingBalance: frm.openingBalance,
            createdBy: frm.createdBy,
          },
        });
      }

      for (const cus of seed.customers) {
        await tx.creditCustomer.upsert({
          where: { id: cus.id },
          update: {},
          create: {
            id: cus.id,
            orgId: cus.orgId,
            code: cus.code,
            name: cus.name,
            phone: cus.phone,
            groupId: cus.groupId,
            creditLimit: cus.creditLimit ?? null,
            openingBalance: cus.openingBalance,
            createdBy: cus.createdBy,
          },
        });
      }

      // 5. Consignments, Inventory, Journals, Invoices, Vouchers, Loans
      for (const con of seed.consignments) {
        await tx.consignmentReceipt.upsert({
          where: { id: con.id },
          update: {},
          create: {
            id: con.id,
            orgId: con.orgId,
            receiptNo: con.receiptNo,
            date: con.date,
            time: con.time,
            farmerId: con.farmerId,
            farmerName: con.farmerName,
            brokerName: con.brokerName,
            branch: con.branch,
            center: con.center,
            warehouse: con.warehouse,
            item: con.item,
            grade: con.grade,
            packageType: con.packageType,
            packageCount: con.packageCount,
            soldCount: con.soldCount,
            remainingCount: con.remainingCount,
            grossWeight: con.grossWeight,
            netWeight: con.netWeight,
            unit: con.unit,
            batchNo: con.batchNo,
            notes: con.notes,
            status: con.status,
            isPosted: con.isPosted,
            createdBy: con.createdBy,
          },
        });
      }

      for (const mov of seed.inventoryMovements) {
        await tx.inventoryMovement.upsert({
          where: { id: mov.id },
          update: {},
          create: {
            id: mov.id,
            orgId: mov.orgId,
            movementNo: mov.movementNo,
            date: mov.date,
            type: mov.type,
            ownership: mov.ownership,
            warehouse: mov.warehouse,
            targetWarehouse: mov.targetWarehouse ?? null,
            batchNo: mov.batchNo,
            item: mov.item,
            unit: mov.unit,
            qtyIn: mov.qtyIn,
            qtyOut: mov.qtyOut,
            unitCost: mov.unitCost,
            farmerId: mov.farmerId ?? null,
            farmerName: mov.farmerName ?? null,
            sourceType: mov.sourceType,
            sourceId: mov.sourceId ?? null,
            sourceRef: mov.sourceRef ?? null,
            notes: mov.notes,
            status: mov.status,
            createdBy: mov.createdBy,
          },
        });
      }

      for (const je of seed.journalEntries) {
        await tx.journalEntry.upsert({
          where: { id: je.id },
          update: {},
          create: {
            id: je.id,
            orgId: je.orgId,
            entryNo: je.entryNo,
            date: je.date,
            type: je.type,
            currencyCode: je.currencyCode,
            exchangeRate: je.exchangeRate,
            reference: je.reference,
            sourceType: je.sourceType ?? 'manual',
            sourceId: je.sourceId ?? null,
            description: je.description,
            isPosted: je.isPosted,
            status: je.status,
            createdBy: je.createdBy,
            lines: {
              create: je.lines.map((line, index) => ({
                id: line.id,
                accountId: line.accountId,
                accountCode: line.accountCode,
                accountName: line.accountName,
                partyType: line.partyType ?? 'none',
                partyId: line.partyId ?? null,
                partyName: line.partyName ?? null,
                currencyCode: line.currencyCode,
                exchangeRate: line.exchangeRate,
                debit: line.debit,
                credit: line.credit,
                description: line.description,
                sortOrder: index + 1,
              })),
            },
          },
        });
      }

      for (const inv of seed.invoices) {
        await tx.consignmentInvoice.upsert({
          where: { id: inv.id },
          update: {},
          create: {
            id: inv.id,
            orgId: inv.orgId,
            refNo: inv.refNo,
            entryNo: inv.entryNo,
            date: inv.date,
            center: inv.center,
            saleType: inv.saleType,
            accountNo: inv.accountNo,
            extraNo: inv.extraNo,
            farmerId: inv.farmerId,
            farmerName: inv.farmerName,
            brokerName: inv.brokerName,
            driverName: inv.driverName,
            defaultItem: inv.defaultItem,
            unit: inv.unit,
            cashboxId: inv.cashboxId,
            currencyCode: inv.currencyCode,
            exchangeRate: inv.exchangeRate,
            commissionRate: inv.commissionRate,
            commissionEnabled: inv.commissionEnabled,
            manualCommission: inv.manualCommission,
            isSuspended: inv.isSuspended,
            isPosted: inv.isPosted,
            status: inv.status,
            pinItem: inv.pinItem,
            expenses: inv.expenses as unknown as object,
            discounts: inv.discounts,
            paidAmount: inv.paidAmount,
            notes: inv.notes,
            consignmentId: inv.consignmentId ?? null,
            settlementId: inv.settlementId ?? null,
            journalEntryId: inv.journalEntryId ?? null,
            createdBy: inv.createdBy,
            cashLines: {
              create: inv.cashLines.map((cl) => ({
                id: cl.id,
                item: cl.item,
                brokerName: cl.brokerName,
                qty: cl.qty,
                price: cl.price,
                currencyCode: cl.currencyCode,
                exchangeRate: cl.exchangeRate,
                date: cl.date,
                sortOrder: cl.sortOrder,
              })),
            },
            creditLines: {
              create: inv.creditLines.map((crl) => ({
                id: crl.id,
                item: crl.item,
                customerId: crl.customerId,
                customerName: crl.customerName,
                qty: crl.qty,
                price: crl.price,
                fees: crl.fees,
                currencyCode: crl.currencyCode,
                exchangeRate: crl.exchangeRate,
                date: crl.date,
                sortOrder: crl.sortOrder,
              })),
            },
          },
        });
      }

      for (const v of seed.vouchers) {
        await tx.voucher.upsert({
          where: { id: v.id },
          update: {},
          create: {
            id: v.id,
            orgId: v.orgId,
            voucherNo: v.voucherNo,
            batchId: v.batchId,
            type: v.type,
            partyType: v.partyType,
            date: v.date,
            partyId: v.partyId,
            partyName: v.partyName,
            amount: v.amount,
            currencyCode: v.currencyCode,
            exchangeRate: v.exchangeRate,
            cashboxId: v.cashboxId,
            notes: v.notes,
            invoiceRef: v.invoiceRef ?? null,
            status: v.status,
            isPosted: v.isPosted,
            journalEntryId: v.journalEntryId ?? null,
            createdBy: v.createdBy,
          },
        });
      }

      for (const ln of seed.loans) {
        await tx.farmerLoan.upsert({
          where: { id: ln.id },
          update: {},
          create: {
            id: ln.id,
            orgId: ln.orgId,
            loanNo: ln.loanNo,
            kind: ln.kind,
            farmerId: ln.farmerId,
            farmerName: ln.farmerName,
            date: ln.date,
            currencyCode: ln.currencyCode,
            exchangeRate: ln.exchangeRate,
            amount: ln.amount,
            reason: ln.reason,
            cashboxId: ln.cashboxId ?? null,
            item: ln.item ?? null,
            qty: ln.qty ?? null,
            unit: ln.unit ?? null,
            unitCost: ln.unitCost ?? null,
            warehouse: ln.warehouse ?? null,
            paidAmount: ln.paidAmount,
            remainingAmount: ln.remainingAmount,
            status: ln.status,
            isPosted: ln.isPosted,
            settlementId: ln.settlementId ?? null,
            journalEntryId: ln.journalEntryId ?? null,
            createdBy: ln.createdBy,
            installments: {
              create: ln.installments.map((inst) => ({
                id: inst.id,
                dueDate: inst.dueDate,
                amount: inst.amount,
                paidAmount: inst.paidAmount,
                status: inst.status,
              })),
            },
            repayments: {
              create: ln.repayments.map((rep) => ({
                id: rep.id,
                date: rep.date,
                amount: rep.amount,
                method: rep.method,
                refNo: rep.refNo,
                notes: rep.notes,
              })),
            },
          },
        });
      }
    },
    { timeout: 30000 },
    prisma
  );

  console.log('Development PostgreSQL seed completed safely (non-destructive upserts).');
}

runDevSeed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
