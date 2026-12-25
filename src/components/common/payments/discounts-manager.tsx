'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useDiscounts } from '@/hooks/common/payments/use-discounts';
import { formatMoney } from '@/lib/common/helpers/money';
import { discountFields, refineDiscount } from '@/schemas/common/payments/discount.schema';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export type DiscountRowUI = {
  id: string;
  code: string;
  name: string;
  type: 'percentage' | 'fixed_amount';
  value: number;
  currencyCode: string | null;
  duration: 'once' | 'repeating' | 'forever';
  durationCycles: number | null;
  maxRedemptions: number | null;
  endsAt: Date | string | null;
  isActive: boolean;
};

/** The API's own rules, with dates as the browser's date input gives them. */
const formSchema = z.object({
  ...discountFields,
  value: z.number({ error: 'Required' }).int().min(1),
  currencyCode: z.string().optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
}).superRefine(refineDiscount);
type FormValues = z.infer<typeof formSchema>;

export type DiscountInput = Omit<FormValues, 'startsAt' | 'endsAt'> & { startsAt?: Date; endsAt?: Date; priceIds: string[] };

function describe(d: DiscountRowUI): string {
  const amount = d.type === 'percentage' ? `${d.value}%` : formatMoney(d.value, d.currencyCode ?? '');
  const dur = d.duration === 'repeating' ? ` · ${d.durationCycles} cycles` : d.duration === 'forever' ? ' · forever' : '';
  return amount + dur;
}

/** List, create and switch discount codes. The audience wrapper says where they live and how prices are named. */
export function DiscountsManager<TCreate>({ url, description, discounts, priceOptions, toInput }: {
  url: string;
  description: string;
  discounts: DiscountRowUI[];
  priceOptions: { id: string; label: string }[];
  toInput: (values: DiscountInput) => TCreate;
}) {
  const { create, setActive, isPending } = useDiscounts<TCreate>(url);
  const [open, setOpen] = useState(false);
  const [selectedPrices, setSelectedPrices] = useState<string[]>([]);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { code: '', name: '', type: 'percentage', value: undefined, currencyCode: '', duration: 'once' },
  });
  const type = form.watch('type');
  const duration = form.watch('duration');

  async function submit(values: FormValues) {
    const input = toInput({
      ...values,
      currencyCode: values.type === 'fixed_amount' ? values.currencyCode?.trim().toUpperCase() : undefined,
      durationCycles: values.duration === 'repeating' ? values.durationCycles : undefined,
      startsAt: values.startsAt ? new Date(values.startsAt) : undefined,
      endsAt: values.endsAt ? new Date(values.endsAt) : undefined,
      priceIds: selectedPrices,
    });
    try {
      await create.mutateAsync(input);
    } catch {
      return; // stays open, with the server's message in the form
    }
    setOpen(false);
    form.reset();
    setSelectedPrices([]);
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div>
          <CardTitle>Discounts</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button size="sm" />}>New code</DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New discount code</DialogTitle></DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(submit)} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="code" render={({ field }) => (
                    <FormItem><FormLabel>Code</FormLabel><FormControl><Input placeholder="LAUNCH20" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="name" render={({ field }) => (
                    <FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder="Launch promo" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="type" render={({ field }) => (
                    <FormItem><FormLabel>Type</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="percentage">Percentage</SelectItem>
                          <SelectItem value="fixed_amount">Fixed amount</SelectItem>
                        </SelectContent>
                      </Select><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="value" render={({ field }) => (
                    <FormItem><FormLabel>{type === 'percentage' ? 'Percent off' : 'Amount (minor)'}</FormLabel>
                      <FormControl><Input type="number" value={Number.isNaN(field.value) ? '' : (field.value ?? '')}
                        onChange={(e) => field.onChange(e.target.valueAsNumber)} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                {type === 'fixed_amount' && (
                  <FormField control={form.control} name="currencyCode" render={({ field }) => (
                    <FormItem><FormLabel>Currency</FormLabel><FormControl><Input placeholder="USD" maxLength={3} {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                )}
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="duration" render={({ field }) => (
                    <FormItem><FormLabel>Duration</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="once">Once</SelectItem>
                          <SelectItem value="repeating">Repeating</SelectItem>
                          <SelectItem value="forever">Forever</SelectItem>
                        </SelectContent>
                      </Select><FormMessage /></FormItem>
                  )} />
                  {duration === 'repeating' && (
                    <FormField control={form.control} name="durationCycles" render={({ field }) => (
                      <FormItem><FormLabel>Cycles</FormLabel>
                        <FormControl><Input type="number" value={Number.isNaN(field.value) ? '' : (field.value ?? '')}
                          onChange={(e) => field.onChange(e.target.valueAsNumber)} /></FormControl><FormMessage /></FormItem>
                    )} />
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="maxRedemptions" render={({ field }) => (
                    <FormItem><FormLabel>Max redemptions</FormLabel>
                      <FormControl><Input type="number" placeholder="unlimited" value={Number.isNaN(field.value) ? '' : (field.value ?? '')}
                        onChange={(e) => field.onChange(Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber)} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="maxRedemptionsPerCustomer" render={({ field }) => (
                    <FormItem><FormLabel>Max per customer</FormLabel>
                      <FormControl><Input type="number" placeholder="unlimited" value={Number.isNaN(field.value) ? '' : (field.value ?? '')}
                        onChange={(e) => field.onChange(Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber)} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="startsAt" render={({ field }) => (
                    <FormItem><FormLabel>Starts</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="endsAt" render={({ field }) => (
                    <FormItem><FormLabel>Expires</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                {priceOptions.length > 0 && (
                  <FormItem>
                    <FormLabel>Applies to</FormLabel>
                    <p className="text-xs text-muted-foreground">No selection = every price</p>
                    <div className="max-h-32 space-y-1 overflow-auto">
                      {priceOptions.map((p) => (
                        <label key={p.id} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={selectedPrices.includes(p.id)}
                            onChange={(e) => setSelectedPrices((s) => e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id))}
                          />
                          {p.label}
                        </label>
                      ))}
                    </div>
                  </FormItem>
                )}
                {create.error && <p className="text-sm text-destructive">{create.error.message}</p>}
                <Button type="submit" disabled={isPending}>Create</Button>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {discounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No codes yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead><TableHead>Discount</TableHead><TableHead>Ends</TableHead><TableHead>Active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {discounts.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <div className="font-medium">{d.code}</div>
                    <div className="text-xs text-muted-foreground">{d.name}</div>
                  </TableCell>
                  <TableCell>{describe(d)}</TableCell>
                  <TableCell>{d.endsAt ? new Date(d.endsAt).toLocaleDateString() : '—'}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Switch checked={d.isActive} disabled={isPending} onCheckedChange={(v) => setActive.mutate({ id: d.id, isActive: v === true })} />
                      {!d.isActive && <Badge variant="secondary">off</Badge>}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
