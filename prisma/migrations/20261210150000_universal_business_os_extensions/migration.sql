-- CreateEnum
CREATE TYPE "CatalogItemType" AS ENUM ('SERVICE', 'GOODS', 'SUBSCRIPTION');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('PURCHASE_RECEIPT', 'SALE_ISSUE', 'ADJUSTMENT');

-- CreateTable
CREATE TABLE "TenantExtension" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "extensionKey" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL DEFAULT '{}',
    "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantExtension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationPolicy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "policyKey" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "itemType" "CatalogItemType" NOT NULL DEFAULT 'SERVICE',
    "defaultSupplyType" "WhtSupplyType" NOT NULL DEFAULT 'SERVICES',
    "unitLabel" TEXT NOT NULL DEFAULT 'Unit',
    "unitPriceEtb" DECIMAL(19,4) NOT NULL,
    "revenueAccountId" TEXT,
    "costAccountId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "catalogItemId" TEXT NOT NULL,
    "movementType" "InventoryMovementType" NOT NULL,
    "quantityDelta" DECIMAL(12,4) NOT NULL,
    "unitCostEtb" DECIMAL(19,4) NOT NULL,
    "totalCostEtb" DECIMAL(19,4) NOT NULL,
    "referenceNumber" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "journalEntryId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TenantExtension_organizationId_isEnabled_idx" ON "TenantExtension"("organizationId", "isEnabled");

-- CreateIndex
CREATE UNIQUE INDEX "TenantExtension_organizationId_extensionKey_key" ON "TenantExtension"("organizationId", "extensionKey");

-- CreateIndex
CREATE INDEX "OrganizationPolicy_organizationId_policyKey_effectiveFrom_idx" ON "OrganizationPolicy"("organizationId", "policyKey", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationPolicy_organizationId_policyKey_effectiveFrom_key" ON "OrganizationPolicy"("organizationId", "policyKey", "effectiveFrom");

-- CreateIndex
CREATE INDEX "CatalogItem_organizationId_itemType_isActive_idx" ON "CatalogItem"("organizationId", "itemType", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogItem_organizationId_sku_key" ON "CatalogItem"("organizationId", "sku");

-- CreateIndex
CREATE INDEX "InventoryMovement_organizationId_catalogItemId_occurredAt_idx" ON "InventoryMovement"("organizationId", "catalogItemId", "occurredAt");

-- AddForeignKey
ALTER TABLE "TenantExtension" ADD CONSTRAINT "TenantExtension_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationPolicy" ADD CONSTRAINT "OrganizationPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogItem" ADD CONSTRAINT "CatalogItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogItem" ADD CONSTRAINT "CatalogItem_revenueAccountId_fkey" FOREIGN KEY ("revenueAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogItem" ADD CONSTRAINT "CatalogItem_costAccountId_fkey" FOREIGN KEY ("costAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "CatalogItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
