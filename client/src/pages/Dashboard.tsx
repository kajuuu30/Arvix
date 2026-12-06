import { ArrowUpRight, Banknote, FileText, Package, Plus, ShoppingCart, SlidersHorizontal, TrendingUp, Users, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Dashboard as DashboardData, Order, Page } from '../types';
import { money } from '../utils/format';
import { chartData, Empty, OrdersTable, Quick, Stat } from '../components/AppComponents';

type Props = {
  user: string;
  dashboard: DashboardData | null;
  orders: Order[];
  onChangePage: (page: Page) => void;
  onAddProduct: () => void;
  onAddCustomer: () => void;
  onOpenInvoice: (order: Order) => void;
};

export default function DashboardPage({
  user, dashboard, orders, onChangePage, onAddProduct, onAddCustomer, onOpenInvoice,
}: Props) {
  return <>
    <div className="page-heading"><div><div className="eyebrow">SUNDAY, {new Date().toLocaleDateString('en-IN',{day:'2-digit',month:'long',year:'numeric'}).toUpperCase()}</div><h1>Good morning, {user} <span className="wave">✦</span></h1><p>Here’s what’s happening with your store today.</p></div><button className="button primary" onClick={()=>onChangePage('billing')}><Plus size={17}/> New sale</button></div>
     <div className="stats-grid"><Stat icon={Banknote} label="Today's sales" value={money(dashboard?.todaySales||0)} trend="Daily revenue" tone="blue"/><Stat icon={Package} label="Total products" value={String(dashboard?.totalProducts||0)} trend={`${dashboard?.lowStock.length||0} low stock alerts`} tone="purple"/><Stat icon={Users} label="Customers" value={String(dashboard?.totalCustomers||0)} trend="Customer accounts" tone="green"/><Stat icon={Wallet} label="Outstanding due" value={money(dashboard?.outstandingDue||0)} trend="Pending collection" tone="orange"/></div>
     <div className="dashboard-grid"><section className="panel sales-panel"><div className="panel-heading"><div><h2>Sales snapshot</h2><p>Current month performance</p></div><span className="pill positive"><TrendingUp size={13}/> This month</span></div><div className="sales-number">{money(dashboard?.monthlySales||0)}</div><div className="sales-caption"><span className="mini-bars"><i/><i/><i/><i/><i/><i/><i/></span><span>Recorded revenue this month</span></div><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData(orders)} margin={{top:10,right:4,left:-18,bottom:0}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf0f5"/><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{fill:'#8b93a5',fontSize:11}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#8b93a5',fontSize:11}}/><Tooltip formatter={(v:any)=>money(Number(v))}/><Bar dataKey="sales" fill="#5267e8" radius={[5,5,0,0]} maxBarSize={30}/></BarChart></ResponsiveContainer></div></section>
      <section className="panel quick-panel"><div className="panel-heading"><div><h2>Quick actions</h2><p>Get things done faster</p></div><SlidersHorizontal size={17} color="#9299aa"/></div><div className="quick-list"><Quick icon={ShoppingCart} title="Create new sale" desc="Bill products and collect payment" onClick={()=>onChangePage('billing')} color="blue"/><Quick icon={Package} title="Add a product" desc="Update your inventory catalog" onClick={()=>onAddProduct()} color="purple"/><Quick icon={Users} title="Add a customer" desc="Create a customer account" onClick={()=>onAddCustomer()} color="green"/><Quick icon={FileText} title="View invoices" desc="Find previous transactions" onClick={()=>onChangePage('invoices')} color="orange"/></div></section></div>
     <div className="bottom-grid"><section className="panel"><div className="panel-heading"><div><h2>Recent transactions</h2><p>Latest invoices from your store</p></div><button className="text-button" onClick={()=>onChangePage('invoices')}>View all <ArrowUpRight size={14}/></button></div><OrdersTable orders={(dashboard?.recentOrders||[])} onOpen={onOpenInvoice}/></section><section className="panel"><div className="panel-heading"><div><h2>Low stock</h2><p>Products to restock soon</p></div><span className="count-badge">{dashboard?.lowStock.length||0}</span></div>{(dashboard?.lowStock||[]).length===0?<Empty text="All products are well stocked."/>:<div className="stock-list">{dashboard!.lowStock.map(p=><div className="stock-row" key={p.id}><div className="product-avatar">{p.name.slice(0,1).toUpperCase()}</div><div className="stock-info"><b>{p.name}</b><small>{p.category}</small></div><div className="stock-qty"><strong>{p.stock} {p.unit}</strong><small>Remaining</small></div></div>)}</div>}</section></div>
    
  </>;
}
