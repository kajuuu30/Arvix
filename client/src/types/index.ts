export type Product = {id:number;name:string;category:string;retailPrice:number;wholesalePrice:number;purchasePrice:number;stock:number;unit:string};
export type Customer = {id:number;name:string;phone:string;address:string;total:number;due:number};
export type Item = {productId:number|null;name:string;unit:string;qty:number;price:number};
export type Order = {id:number;invoiceNo:string;customerId:number|null;customerName:string;type:string;subtotal:number;discount:number;total:number;paid:number;due:number;date:string;items:{id:number;name:string;unit:string;qty:number;price:number;total:number}[]};
export type Dashboard = {totalProducts:number;totalCustomers:number;todaySales:number;outstandingDue:number;monthlySales:number;recentOrders:Order[];lowStock:Product[]};
export type Page = 'dashboard'|'products'|'customers'|'billing'|'invoices'|'ledger'|'arvix'|'settings';
