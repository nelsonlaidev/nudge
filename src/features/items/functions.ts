import { createServerFn } from '@tanstack/react-start'

import {
  createItemSchema,
  itemIdSchema,
  listItemsFilterSchema,
  toggleItemStatusSchema,
  updateItemSchema,
} from '@/lib/items'
import {
  completeOrAdvanceItem,
  createItem,
  deleteItem,
  getOverview,
  listItems,
  toggleItemStatus,
  updateItem,
} from '@/server/items'

export const listItemsFn = createServerFn({ method: 'GET' })
  .validator(listItemsFilterSchema)
  .handler(async ({ data }) => listItems(data))

export const getOverviewFn = createServerFn({ method: 'GET' }).handler(async () => getOverview())

export const createItemFn = createServerFn({ method: 'POST' })
  .validator(createItemSchema)
  .handler(({ data }) => createItem(data))

export const updateItemFn = createServerFn({ method: 'POST' })
  .validator(updateItemSchema)
  .handler(({ data }) => updateItem(data))

export const deleteItemFn = createServerFn({ method: 'POST' })
  .validator(itemIdSchema)
  .handler(({ data }) => deleteItem(data.id))

export const completeOrAdvanceItemFn = createServerFn({ method: 'POST' })
  .validator(itemIdSchema)
  .handler(({ data }) => completeOrAdvanceItem(data.id))

export const toggleItemStatusFn = createServerFn({ method: 'POST' })
  .validator(toggleItemStatusSchema)
  .handler(({ data }) => toggleItemStatus(data.id, data.status))
