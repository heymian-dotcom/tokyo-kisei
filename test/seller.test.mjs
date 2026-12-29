import test from 'node:test'
import assert from 'node:assert/strict'
import { sellerData, saleQuote } from '../collector/browser.ts'

const receipt =
  '1 Flight Info 2 Payment Customer support Search Bookings Sign In Hong Kong Tokyo Change flight Depart Fri, Mar 05 4h 5m 14:00 HKG Hong Kong International Airport T2 HK Express UO650 Airbus 321 Economy 19:05 NRT Tokyo Narita Airport T2 Return Tue, Mar 09 5h 25m 20:55 NRT Tokyo Narita Airport T2 HK Express UO693 Airbus 321 Economy 01:20 03-10 HKG Hong Kong International Airport T1 Saver HK$1,767 Cancellation policy Add Contact Information Total HK$1,767 Price Details Passenger1 Adult (≥ 12 years) HK$1,767 Fare HK$589 Taxes & fees HK$1,178 Total HK$1,767 Partner Supplier'
const when = Date.parse('2026-12-29T10:55:17Z')
const d = { airport: 'NRT', depart: '2027-03-05', back: '2027-03-09' }

test('Narita receipt requires correct airport, overnight date and taxes', () => {
  const ticket = sellerData(receipt, d, when)
  assert.equal(ticket.price, 1767)
  assert.equal(ticket.ticket[1].arrive, '2027-03-10')
  assert.equal(sellerData(receipt, { ...d, airport: 'HND' }, when), undefined)
  for (const wrong of [
    receipt.replace('HK$589', 'HK$588'),
    receipt.replace('03-10', '03-09'),
    receipt.replace('NRT Tokyo Narita', 'HND Haneda'),
    receipt.replace('14:00', '13:00'),
    receipt.replace('Economy', 'Business Class'),
  ]) {
    assert.equal(sellerData(wrong, d, when), undefined)
  }
  const sale = { ...ticket, market: ticket.ticket, schedule: ticket.ticket }
  assert.equal(saleQuote(sale, when).airport, 'NRT')
  assert.equal(saleQuote(sale, when + 900000), undefined)
  const different = structuredClone(sale.schedule)
  different[1].number = 'UO871'
  assert.equal(saleQuote({ ...sale, schedule: different }, when), undefined)
})

test('actual receipt text distinguishes baggage for each direction', () => {
  const none =
    'Personal Item Implemented according to airline regulations Carry-on Bag No free carry-on baggage Check-in Bag No free checked baggage'
  const included =
    'Carry-on Bag 1 piece(s) per person, 7 kg/piece Check-in Bag 2 piece(s) per person, 23 kg/piece'
  const text = (a, b) => receipt + ' Baggage Depart ' + a + ' Return ' + b + ' Change & Refund Policy'
  const seller = sellerData(text(none, none), d, when)
  const quote = saleQuote({ ...seller, market: seller.ticket, schedule: seller.ticket }, when)
  assert.equal(quote.checkedBags, 0)
  assert.equal(quote.carryOn, 0)
  assert.deepEqual(quote.bagInfo, ['0/0', '0/0'])
  assert.deepEqual(sellerData(text(none, included), d, when).bagInfo, ['0/0', '1×7/2×23'])
  assert.equal(sellerData(receipt, d, when).checkedBags, 'unknown')
})
